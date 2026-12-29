// 启动器的后台：只监听本机。负责安装依赖、构建网页、启动和停止游戏服务器、检查要加入的地址，界面在 menu.html。
// 游戏服务器以正式模式运行：不向朋友开放源码和调参，也不会因为改代码而重启。
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer, get as httpGet } from 'node:http';
import { get as httpsGet } from 'node:https';
import { join } from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import { shareAddresses } from '../server/addresses.ts';
import { parseParty } from '../shared/levels/level.ts';

const APP = 'bigwalk-menu';
const MENU_PORTS = [3939, 4939, 18939];
const OPENING_MS = 15_000;

/** 把玩家输入的地址或邀请链接变成网址；不认识时返回 null。只写 IP 时补上 https 和默认端口。 */
export function parseAddress(text) {
  const s = String(text ?? '').trim().replaceAll('：', ':').replaceAll('。', '.');
  if (!s || /\s/.test(s)) return null;
  const hasScheme = /^[a-z][a-z\d+.-]*:\/\//i.test(s);
  try {
    const url = new URL(hasScheme ? s : `https://${s}`);
    if (!/^https?:$/.test(url.protocol) || url.username || url.password) return null;
    if (!hasScheme && !url.port && /^(\d+\.){3}\d+$|^localhost$/.test(url.hostname)) url.port = '3443';
    const room = url.searchParams.get('room');
    return `${url.origin}/${room ? `?room=${encodeURIComponent(room)}` : ''}`;
  } catch { return null; }
}

/** 取网页内容；连不上或超时返回 null。证书是自签名的，这里只看对方是不是本游戏，不传任何数据。 */
const fetchText = (url, timeout = 5000) => new Promise((resolve) => {
  const get = url.startsWith('https:') ? httpsGet : httpGet;
  const req = get(url, { rejectUnauthorized: false, signal: AbortSignal.timeout(timeout) }, (res) => {
    let body = '';
    res.setEncoding('utf8');
    res.on('data', (d) => { body += d; if (body.length > 200_000) req.destroy(); });
    res.on('end', () => resolve(body));
    res.on('error', () => resolve(null));
    res.on('close', () => resolve(body));
  });
  req.on('error', () => resolve(null));
});

const quiet = Boolean(process.env.NO_OPEN); // 测试用：不打开任何窗口
const windows = process.platform === 'win32';

/** 用默认浏览器打开。不经过 cmd：网址来自玩家输入，其中的 & 会被它当成命令。 */
function openBrowser(url) {
  if (quiet) return;
  const [cmd, ...args] = windows ? ['rundll32', 'url.dll,FileProtocolHandler', url] : [process.platform === 'darwin' ? 'open' : 'xdg-open', url];
  spawn(cmd, args, { stdio: 'ignore' }).on('error', () => console.log(`请手动打开 ${url}`));
}

/** 用 Edge / Chrome 的应用窗口打开（没有标签页和地址栏）。独立的用户目录使该进程恰好随窗口关闭而退出。找不到浏览器时返回 null。 */
function openWindow(url, root) {
  const { ProgramFiles: a, 'ProgramFiles(x86)': b, LOCALAPPDATA: c } = process.env;
  const exe = [
    ...[b, a].map((d) => d && join(d, 'Microsoft/Edge/Application/msedge.exe')), ...[a, b, c].map((d) => d && join(d, 'Google/Chrome/Application/chrome.exe')),
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium',
  ].find((p) => p && existsSync(p));
  if (!exe) return null;
  const p = spawn(exe, [`--app=${url}`, `--user-data-dir=${join(root, '.launcher', 'profile')}`, '--window-size=560,800',
    '--no-first-run', '--no-default-browser-check', '--disable-background-mode', '--disable-extensions', '--disable-sync'], { stdio: 'ignore' });
  p.unref();
  return p;
}

export async function runMenu({ root, probe, badPackages, menuPort, ports, fixedHttps }) {
  let status = 'idle', party = 2, step = '', error = '', port = 0, httpsPort = 0, child = null, attempt = 0, rooms = [];
  let pageOpen = false, openedAt = -Infinity; // 本机的游戏页；上次打开的时刻
  // 浏览器启动和加载页面需要时间，这期间连点也不能再开
  const gameOpen = () => pageOpen || performance.now() - openedAt < OPENING_MS;

  // ---------- 日志 ----------
  let log = [];
  const say = (text) => {
    console.log(text);
    log = [...log, ...stripVTControlCharacters(String(text)).split(/\r?\n/).filter((l) => l.trim())].slice(-200);
  };
  /** 启动子进程并把输出按行记入日志 */
  function run(command, args, options = {}) {
    const p = child = spawn(command, args, { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], ...options });
    for (const stream of [p.stdout, p.stderr]) {
      let rest = '';
      stream.setEncoding('utf8');
      stream.on('data', (d) => { const lines = (rest + d).split('\n'); rest = lines.pop(); if (lines.length) say(lines.join('\n')); });
      stream.on('end', () => { if (rest) say(rest); });
    }
    return p;
  }
  const finished = (p) => new Promise((resolve, reject) => { p.on('close', resolve); p.on('error', reject); });

  // ---------- 界面连接：状态有变化就推送 ----------
  const pages = new Set();
  let sent = '', connected = false, browser = null;
  const state = () => ({
    app: APP, status, party, step, error, log, windows,
    ...(status === 'running' ? {
      httpsPort, rooms, gameOpen: gameOpen(), addresses: shareAddresses().map((a) => ({ label: a.label, vpn: a.vpn, url: `https://${a.address}:${httpsPort}` })),
    } : {}),
  });
  function push() {
    const data = JSON.stringify(state());
    if (data === sent) return;
    sent = data;
    for (const res of pages) res.write(`data: ${data}\n\n`);
  }
  // 窗口关了就退出。窗口还在但连接断了（刷新、休眠、页面被系统冻结）不算
  const exitIfClosed = () => setTimeout(() => { if (connected && !pages.size && !browser) process.exit(); }, 3000);

  // ---------- 操作 ----------
  /** people：参与人数，决定各关的规格 */
  async function create(people) {
    if (status === 'starting' || status === 'running') return;
    party = people;
    status = 'starting'; error = ''; log = []; rooms = []; pageOpen = false; openedAt = -Infinity;
    const mine = ++attempt, cancelled = () => mine !== attempt;
    const fail = (message) => { if (!cancelled()) { status = 'error'; error = message; child = null; push(); } };
    const next = (text) => { step = text; say(text); push(); };
    try {
      if (badPackages().length) {
        next('正在安装依赖，可能需要几分钟…');
        const code = await finished(run('npm install --include=dev', [], { shell: true }));
        if (cancelled()) return;
        if (code !== 0) return fail('依赖安装失败，原因见下方日志。如果是网络问题，请检查网络或换用国内 npm 镜像后重试。');
        if (badPackages().length) return fail('安装后仍有依赖不正确。请删除 node_modules 文件夹后重试。');
      }

      next('正在准备游戏网页…');
      const code = await finished(run(process.execPath, [join(root, 'node_modules/vite/bin/vite.js'), 'build']));
      if (cancelled()) return;
      if (code !== 0) return fail('网页构建失败，原因见下方日志。');

      next('正在启动服务器…');
      port = 0;
      for (const p of ports) {
        const secure = fixedHttps || p + 443;
        if (!await probe(p) && !await probe(secure)) { port = p; httpsPort = secure; break; }
      }
      if (cancelled()) return;
      if (!port) return fail(`端口都被占用或保留了（试过 ${ports.join('、')}）。请关闭占用端口的程序后重试。`);

      const server = run(process.execPath, ['server/index.ts'], {
        stdio: ['ignore', 'pipe', 'pipe', 'ipc'], env: { ...process.env, PORT: String(port), HTTPS_PORT: String(httpsPort), PARTY: String(people) },
      });
      server.on('message', (m) => {
        if (cancelled()) return;
        if (m?.ready) status = 'running';
        if (m?.rooms) rooms = m.rooms;
        if (typeof m?.pageOpen === 'boolean') { pageOpen = m.pageOpen; openedAt = -Infinity; }
        push();
      });
      server.on('error', (e) => fail(`服务器无法启动：${e.message}`));
      server.on('exit', () => fail('服务器意外停止，原因见下方日志。'));
    } catch (e) { fail(`启动失败：${e.message}`); }
  }

  async function stop() {
    attempt++;
    const old = child;
    child = null; status = 'idle'; error = ''; log = [];
    if (old && old.exitCode === null && old.signalCode === null) {
      await new Promise((resolve) => { old.once('exit', resolve); old.kill(); });
    }
  }

  async function joinServer(text) {
    const url = parseAddress(text);
    if (!url) return { error: '看不懂这个地址。请粘贴朋友发来的完整链接，或输入类似 100.64.0.1:3443 的地址。' };
    const body = await fetchText(url);
    if (body === null) return { error: '连不上这个服务器。请确认地址没错、对方的服务器开着，并且你们在同一个局域网或虚拟局域网里。' };
    if (!body.includes('<title>BigWalk Online</title>')) return { error: '这个地址能连上，但不是 BigWalk Online 服务器。请检查端口。' };
    openBrowser(url);
    return { url };
  }

  const actions = {
    create: (body) => {
      const people = parseParty(body);
      if (!people) return { error: '参与人数只能是 2、3 或 4 人及以上。' };
      void create(people);
      return state();
    },
    stop: async () => { await stop(); return state(); },
    join: joinServer,
    /** 已经开着就不再打开；body 为 again 时照样再开一个 */
    play: (body) => {
      if (status !== 'running') return { error: '服务器没有运行。' };
      if (body !== 'again' && gameOpen()) return { open: true };
      openedAt = performance.now();
      const url = `http://localhost:${port}/`;
      openBrowser(url);
      return { url };
    },
    firewall: () => {
      if (status !== 'running' || !windows) return { error: '服务器没有运行。' };
      if (!quiet) spawn('wscript', [join(root, 'scripts/firewall.vbs'), String(httpsPort)], { stdio: 'ignore' }).on('error', (e) => say(`无法设置防火墙：${e.message}`));
      return {};
    },
  };

  const server = createServer(async (req, res) => {
    const json = (code, data) => res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(JSON.stringify(data));
    try {
      // 只接受启动器窗口自己的请求，防止别的网站借浏览器操作本机
      const host = req.headers.host, own = [`127.0.0.1:${server.address().port}`, `localhost:${server.address().port}`];
      if (!own.includes(host) || (req.method !== 'GET' && req.headers.origin !== `http://${host}`)) return json(403, { error: '拒绝访问' });
      const path = req.url.split('?')[0];
      if (req.method === 'GET') {
        if (path === '/') return res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }).end(await readFile(join(root, 'scripts/menu.html')));
        if (path === '/api/state') return json(200, state());
        if (path === '/api/events') {
          res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' }).write(`data: ${JSON.stringify(state())}\n\n`);
          pages.add(res); connected = true;
          res.on('close', () => { pages.delete(res); exitIfClosed(); });
          return;
        }
      }
      const name = path.replace('/api/', '');
      if (req.method === 'POST' && Object.hasOwn(actions, name)) {
        let body = '';
        for await (const d of req) { body += d; if (body.length > 4096) return json(413, { error: '地址太长' }); }
        const result = await actions[name](body);
        push();
        return json(200, result);
      }
      json(404, { error: 'Not found' });
    } catch (e) { say(e.stack); if (!res.headersSent) json(500, { error: '启动器出错，原因见日志。' }); }
  });
  const listen = (p) => new Promise((resolve) => {
    server.once('error', () => resolve(false));
    server.listen(p, '127.0.0.1', () => resolve(true));
  });

  for (const p of menuPort ? [menuPort] : MENU_PORTS) {
    const url = `http://127.0.0.1:${p}/`;
    if (await probe(p) || !await listen(p)) {
      if (!(await fetchText(`${url}api/state`, 2000))?.includes(APP)) continue;
      console.log('启动器已经开着，再打开一个窗口。');
      if (!quiet && !openWindow(url, root)) openBrowser(url);
      return;
    }
    process.on('exit', () => child?.kill());
    for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => process.exit());
    setInterval(push, 1000); // 网卡地址随时可能变化，例如刚连上虚拟局域网
    console.log(`启动器：${url}`);
    if (quiet) return;
    browser = openWindow(url, root);
    const closed = () => { browser = null; if (connected) exitIfClosed(); else openBrowser(url); };
    if (browser) browser.once('error', closed).once('exit', closed); else closed();
    setTimeout(() => { if (!connected) process.exit(); }, 120_000); // 始终没有窗口连上来，不留在后台
    return;
  }
  throw new Error('启动器没有可用的端口，请用 MENU_PORT 环境变量指定一个。');
}

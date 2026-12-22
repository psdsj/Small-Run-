// 启动前检查：Node 版本、依赖是否装全、端口能否监听。只用 Node 自带模块，因为运行时依赖可能还没装。
//   node scripts/launch.mjs           一键启动（启动服务器.bat）：自动装依赖、自动换端口、打开浏览器
//   node scripts/launch.mjs --check   只检查，有问题时说明原因并以 1 退出；加 --prod 则按 npm start 的需要检查
import { spawn, spawnSync } from 'child_process';
import { existsSync, readFileSync } from 'fs';
import { get } from 'http';
import { createServer } from 'net';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const checkOnly = process.argv.includes('--check'), prod = process.argv.includes('--prod');
// 分散在不同区段：Windows 保留端口时通常一次占掉连续的一大段
const CANDIDATES = [3000, 3210, 4173, 5180, 8080, 8787, 9000, 18080];

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));
const die = (...lines) => { console.error('\n[错误] ' + lines.join('\n       ') + '\n'); process.exit(1); };

function checkNode() {
  const need = readJson(join(root, 'package.json')).engines.node.replace(/^>=/, '');
  const [a, b] = need.split('.').map(Number), [x, y] = process.versions.node.split('.').map(Number);
  if (x < a || (x === a && y < b)) die(`Node.js 版本过低：当前 ${process.versions.node}，需要 ${need} 以上。`, '请到 https://nodejs.org 安装新版后重试。');
}

/** 与 package-lock.json 对照，返回缺失或版本不符的包（含间接依赖，能发现装到一半中断的情况）。 */
function badPackages() {
  const { packages } = readJson(join(root, 'package-lock.json'));
  return Object.keys(packages).filter((path) => {
    const p = packages[path];
    if (!path || p.link || p.optional || p.devOptional || p.peer || (prod && p.dev)) return false;
    try { return readJson(join(root, path, 'package.json')).version !== p.version; } catch { return true; }
  }).map((path) => path.replace(/^.*node_modules\//, ''));
}

const brief = (list) => list.slice(0, 5).join('、') + (list.length > 5 ? ` 等 ${list.length} 个` : '');

function checkPackages() {
  let bad = badPackages();
  if (!bad.length) return;
  if (checkOnly) die(`依赖缺失或版本不符：${brief(bad)}`, '请先运行 npm install。');
  console.log(existsSync(join(root, 'node_modules')) ? `依赖缺失或版本不符（${brief(bad)}），正在安装...` : '首次运行，正在安装依赖...');
  const r = spawnSync('npm install --include=dev', { cwd: root, stdio: 'inherit', shell: true });
  if (r.status !== 0) die('依赖安装失败，原因见上方 npm 输出。', '如果是网络问题，可换用国内镜像后重试：npm config set registry https://registry.npmmirror.com');
  bad = badPackages();
  if (bad.length) die(`安装后仍有依赖不正确：${brief(bad)}`, '请删除 node_modules 文件夹后重试。');
}

/** 尝试监听（与服务器用同样的方式），返回错误码；可用时返回 null。 */
const probe = (port) => new Promise((resolve) => {
  const s = createServer();
  s.once('error', (e) => resolve(e.code));
  s.listen(port, () => s.close(() => resolve(null)));
});

/** 该端口上是否已经是本游戏的服务器。 */
const isRunning = (port) => new Promise((resolve) => {
  const req = get({ host: 'localhost', port, path: '/', timeout: 3000 }, (res) => {
    let body = '';
    res.setEncoding('utf8');
    res.on('data', (d) => { body += d; });
    res.on('end', () => resolve(body.includes('<title>BigWalk Online</title>')));
    res.on('error', () => resolve(false));
  });
  req.on('timeout', () => req.destroy());
  req.on('error', () => resolve(false));
});

const why = (port, code) => code === 'EACCES' ? `端口 ${port} 不允许使用（EACCES），多半被系统保留（常见于 Hyper-V / WSL / Docker）`
  : code === 'EADDRINUSE' ? `端口 ${port} 已被其他程序占用` : `端口 ${port} 不可用（${code}）`;

function envPort(name) {
  if (!process.env[name]) return null;
  const n = Number(process.env[name]);
  if (!Number.isInteger(n) || n < 1 || n > 65535) die(`环境变量 ${name}=${process.env[name]} 不是有效端口。`);
  return n;
}

function open(url) {
  if (process.env.NO_OPEN) return;
  const [cmd, ...args] = process.platform === 'win32' ? ['cmd', '/c', 'start', '', url] : [process.platform === 'darwin' ? 'open' : 'xdg-open', url];
  spawn(cmd, args, { stdio: 'ignore' }).on('error', () => console.log(`请手动打开 ${url}`));
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function check(port, httpsPort) {
  checkPackages();
  if (prod && !existsSync(join(root, 'dist', 'index.html'))) die('还没有构建网页，请先运行 npm run build。');
  const code = await probe(port);
  if (code) {
    if (await isRunning(port)) die(`服务器已经在运行：http://localhost:${port}`);
    die(why(port, code), '可换一个端口：PowerShell 中先执行 $env:PORT=8080，再重新启动。',
      ...(process.platform === 'win32' ? ['查看系统保留的端口：netsh interface ipv4 show excludedportrange protocol=tcp'] : []));
  }
  const secure = await probe(httpsPort);
  if (secure) console.warn(`[警告] HTTPS ${why(httpsPort, secure)}，局域网语音将无法使用；可用 HTTPS_PORT 环境变量更换。`);
  console.log('启动检查通过。');
}

async function launch(fixedPort, fixedHttps) {
  const ports = fixedPort ? [fixedPort] : CANDIDATES, busy = [];
  for (const port of ports) {
    const code = await probe(port);
    if (code) busy.push([port, code]);
    if (code === 'EADDRINUSE' && await isRunning(port)) {
      console.log(`服务器已经在运行，直接打开游戏：http://localhost:${port}`);
      return open(`http://localhost:${port}/`);
    }
  }
  checkPackages();

  const free = ports.filter((p) => !busy.some(([q]) => q === p));
  if (!free.length) die(...busy.map(([p, code]) => why(p, code)), '可设置 PORT 环境变量指定其他端口。');
  let port = free[0]; // HTTPS 端口都不可用时仍能本机游玩，服务器会给出提示
  for (const p of free) if (!await probe(fixedHttps || p + 443)) { port = p; break; }
  if (port !== ports[0]) {
    const [first] = busy;
    console.log(first ? `${why(first[0], first[1])}，改用 ${port}。` : `${ports[0]} 对应的 HTTPS 端口不可用，改用 ${port}。`);
  }

  console.log('正在启动，就绪后会自动打开浏览器。关闭本窗口即停止服务器。\n');
  const server = spawn(process.execPath, ['--watch', 'server/index.ts', '--dev'], {
    cwd: root, stdio: 'inherit', env: { ...process.env, PORT: String(port), HTTPS_PORT: String(fixedHttps || port + 443) },
  });
  let stopped = false;
  server.on('exit', (code) => { stopped = true; process.exitCode = code || 0; });
  for (let i = 0; i < 60 && !stopped; i++) {
    if (await isRunning(port)) return open(`http://localhost:${port}/`);
    await sleep(500);
  }
}

checkNode();
const port = envPort('PORT'), httpsPort = envPort('HTTPS_PORT');
(checkOnly ? check(port || 3000, httpsPort || (port || 3000) + 443) : launch(port, httpsPort))
  .catch((e) => die(e.stack));

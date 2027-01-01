// 网页 + WebSocket(/ws)。HTTP 端口供本机和反向代理使用；HTTPS 端口（自签名证书）供局域网使用，
// 因为浏览器只在安全连接下开放麦克风和键盘锁定。
// --dev 时网页由内嵌的 Vite 提供并支持热更新。
import { readFile } from 'node:fs/promises';
import { createServer, type RequestListener } from 'node:http';
import { createServer as createSecureServer } from 'node:https';
import { extname, join, normalize, sep } from 'node:path';
import { type WebSocket, WebSocketServer } from 'ws';
import { parseParty } from '../shared/levels/level.ts';
import { type ClientMsg, PROTOCOL_VERSION } from '../shared/protocol.ts';
import { TICK } from '../shared/player/sim.ts';
import { shareAddresses } from './addresses.ts';
import { loadCertificate } from './certificate.ts';
import { Notes } from './notes.ts';
import { cleanName, type Room, Rooms, send } from './room.ts';
import { Tuning } from './tuning.ts';

const PORT = Number(process.env.PORT ?? 3000);
const HTTPS_PORT = Number(process.env.HTTPS_PORT ?? PORT + 443);
const PARTY = parseParty(process.env.PARTY);
if (!PARTY) { console.error(`PARTY 应为 2、3 或 4（4 表示 4 人及以上），现在是 ${process.env.PARTY}`); process.exit(1); }
const root = join(import.meta.dirname, '..');
const dist = join(root, 'dist');
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.json': 'application/json', '.woff2': 'font/woff2', '.glb': 'model/gltf-binary', '.mp3': 'audio/mpeg',
};

const serveStatic: RequestListener = async (req, res) => {
  try {
    const path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
    const file = normalize(join(dist, path === '/' ? 'index.html' : path));
    if (!file.startsWith(dist + sep)) throw new Error('outside dist');
    const body = await readFile(file);
    res.writeHead(200, {
      'Content-Type': MIME[extname(file)] ?? 'application/octet-stream',
      'Cache-Control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
    }).end(body);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Not found（生产模式需先运行 npm run build）');
  }
};

let handler = serveStatic;
const http = createServer((req, res) => handler(req, res));
const https = createSecureServer(await loadCertificate(join(root, '.cert')), (req, res) => handler(req, res));
// 每次现查：虚拟局域网可能在服务器启动之后才连上
const invite = () => { const best = shareAddresses()[0]; return best ? `https://${best.address}:${HTTPS_PORT}` : null; };
if (process.argv.includes('--dev')) {
  const { createServer: createVite } = await import('vite');
  // 不读 vite.config.ts：加载它会产生临时文件，使 node --watch 陷入无限重启
  const vite = await createVite({ configFile: false, root: join(root, 'client'), server: { middlewareMode: true, hmr: { server: http } } });
  handler = vite.middlewares;
}

const rooms = new Rooms(PARTY, new Tuning(join(import.meta.dirname, 'tuning.json')), new Notes(join(root, 'docs', 'world-notes.json')));
const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });
http.on('upgrade', (req, socket, head) => {
  const path = req.url?.split('?')[0];
  if (path === '/ws') wss.handleUpgrade(req, socket, head, (ws) => onConnection(ws));
  if (path === '/page') {
    // 只认本机浏览器里的 localhost 页面。经隧道或反向代理进来的朋友也来自本机地址，要靠 Host 区分
    const local = /^(::1|(::ffff:)?127\.)/.test(req.socket.remoteAddress ?? '') && /^localhost(:\d+)?$/.test(req.headers.host ?? '');
    if (local) wss.handleUpgrade(req, socket, head, (ws) => onPage(ws)); else socket.destroy();
  }
});

https.on('upgrade', (...args) => http.emit('upgrade', ...args)); // 包括 Vite 的热更新连接

const alive = new WeakSet<WebSocket>();

/** 本机开着的游戏页（client/src/net/presence.ts），告诉启动器是否还有 */
const localPages = new Set<WebSocket>();
function onPage(ws: WebSocket) {
  const report = () => process.send?.({ pageOpen: localPages.size > 0 });
  alive.add(ws); localPages.add(ws); report();
  ws.on('pong', () => alive.add(ws));
  ws.on('error', () => ws.terminate());
  ws.on('close', () => { localPages.delete(ws); report(); });
}

function onConnection(ws: WebSocket) {
  let room: Room | undefined, id = 0;
  alive.add(ws);
  ws.on('pong', () => alive.add(ws));
  ws.on('error', () => ws.terminate());
  ws.on('close', () => room?.leave(id, ws));
  ws.on('message', (data) => {
    let msg: ClientMsg;
    try { msg = JSON.parse(data.toString()); } catch { return ws.close(); }
    if (!msg || typeof msg !== 'object') return ws.close();
    if (msg.t === 'ping') return send(ws, { t: 'pong', n: msg.n });
    if (room) return room.receive(id, ws, msg);
    if (msg.t !== 'hello') return;

    const fail = (code: 'version' | 'no-room' | 'full' | 'bad-request') => { send(ws, { t: 'error', code }); ws.close(); };
    if (msg.v !== PROTOCOL_VERSION) return fail('version');
    if (msg.room !== null && typeof msg.room !== 'string') return fail('bad-request');
    const target = msg.room === null ? rooms.create() : rooms.get(msg.room);
    if (!target) return fail('no-room');
    const joined = target.join(ws, cleanName(msg.name), typeof msg.token === 'string' ? msg.token : null, invite());
    if (joined === null) return fail('full');
    room = target; id = joined;
  });
}

// 清理已经失联但 TCP 未断开的连接
setInterval(() => {
  for (const ws of wss.clients) {
    if (!alive.delete(ws)) ws.terminate(); else ws.ping();
  }
}, 10_000);

// 固定步长循环：系统定时器不准，用真实时间补齐 tick 数
let next = performance.now();
setInterval(() => {
  const now = performance.now();
  if (now - next > 500) next = now; // 进程被挂起过，不追赶
  for (; next <= now; next += 1000 / TICK) rooms.tick(next);
}, 5);

https.on('error', (e) => console.error(`HTTPS 端口不可用（${e.message}），局域网语音将无法使用`));
https.listen(HTTPS_PORT);
http.on('error', (e: NodeJS.ErrnoException) => {
  const why = e.code === 'EACCES' ? '不允许使用，多半被系统保留（Hyper-V / WSL / Docker）' : e.code === 'EADDRINUSE' ? '已被占用' : '不可用';
  console.error(`端口 ${PORT} ${why}（${e.message}）。请用 PORT 环境变量换一个端口。`);
  process.exit(1);
});
http.listen(PORT, () => {
  console.log(`BigWalk Online  http://localhost:${PORT}   关卡规格：${PARTY} 人${PARTY === 4 ? '及以上' : ''}`);
  for (const a of shareAddresses()) console.log(`  ${a.label}  https://${a.address}:${HTTPS_PORT}   （首次打开会提示证书不受信任，选择"高级 → 继续前往"）`);
  if (!process.send) return;
  // 由启动器启动：告诉它可以进入了，并持续报告在线玩家
  process.send({ ready: true });
  let reported = '';
  setInterval(() => {
    const summary = rooms.summary(), key = JSON.stringify(summary);
    if (key !== reported) { reported = key; process.send!({ rooms: summary }); }
  }, 1000);
});
process.on('disconnect', () => process.exit()); // 启动器意外退出时不留下孤儿进程

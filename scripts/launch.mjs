// 启动前检查：Node 版本、依赖是否装全、端口能否监听。只用 Node 自带模块，因为运行时依赖可能还没装。
//   node scripts/launch.mjs           打开启动器窗口（开始游戏.vbs）：创建或加入服务器，见 menu.mjs
//   node scripts/launch.mjs --check   只检查，有问题时说明原因并以 1 退出；加 --prod 则按 npm start 的需要检查
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { get } from 'http';
import { createServer } from 'net';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const checkOnly = process.argv.includes('--check'), prod = process.argv.includes('--prod');
// 分散在不同区段：Windows 保留端口时通常一次占掉连续的一大段
const CANDIDATES = [3000, 3210, 4173, 5180, 8080, 8787, 9000, 18080];

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));
const die = (...lines) => {
  console.error('\n[错误] ' + lines.join('\n       ') + '\n');
  if (process.env.BIGWALK_WINDOW) { // 没有命令行窗口可看：交给 开始游戏.vbs 弹窗显示
    mkdirSync(join(root, '.launcher'), { recursive: true });
    writeFileSync(join(root, '.launcher', 'error.txt'), '\ufeff' + lines.join('\r\n'), 'utf16le');
  }
  process.exit(1);
};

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
  const bad = badPackages();
  if (bad.length) die(`依赖缺失或版本不符：${brief(bad)}`, '请先运行 npm install。');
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

async function menu(fixedPort, fixedHttps) {
  const { runMenu } = await import('./menu.mjs'); // 其中直接引用 .ts，要先确认 Node 版本够新
  await runMenu({ root, probe, badPackages, menuPort: envPort('MENU_PORT'), ports: fixedPort ? [fixedPort] : CANDIDATES, fixedHttps });
}

checkNode();
const port = envPort('PORT'), httpsPort = envPort('HTTPS_PORT');
(checkOnly ? check(port || 3000, httpsPort || (port || 3000) + 443) : menu(port, httpsPort))
  .catch((e) => die(e.stack));

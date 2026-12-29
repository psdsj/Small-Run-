import assert from 'node:assert/strict';
import { type ChildProcess, spawn } from 'node:child_process';
import { once } from 'node:events';
import { request } from 'node:http';
import type { NetworkInterfaceInfo } from 'node:os';
import { after, before, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import WebSocket from 'ws';
import { shareAddresses } from '../server/addresses.ts';
// @ts-expect-error 启动脚本是普通 JS，没有类型
import { parseAddress } from '../scripts/menu.mjs';
import { PROTOCOL_VERSION, type ServerMsg } from '../shared/protocol.ts';

const MENU = 'http://127.0.0.1:3965', PORT = 3966;
const env = { ...process.env, NO_OPEN: '1', MENU_PORT: '3965', PORT: String(PORT), HTTPS_PORT: '' };
let menu: ChildProcess;
before(async () => {
  menu = spawn(process.execPath, ['scripts/launch.mjs'], { env, stdio: ['ignore', 'pipe', 'inherit'] });
  await once(menu.stdout!, 'data');
});
after(() => { menu.kill(); });

const post = async (path: string, body = '') => (await fetch(MENU + path, { method: 'POST', body, headers: { Origin: MENU } })).json();
const state = async () => (await fetch(`${MENU}/api/state`)).json();
const up = () => fetch(`http://localhost:${PORT}/`).then((r) => r.ok, () => false);
async function until(ok: () => Promise<boolean>) { for (let i = 0; i < 300; i++) { if (await ok()) return; await sleep(100); } throw new Error('等待超时'); }

test('地址：虚拟局域网在前，排除别人连不上的网卡', () => {
  const ip = (address: string, internal = false) => [{ address, family: 'IPv4', internal } as NetworkInterfaceInfo];
  assert.deepEqual(shareAddresses({
    '蓝牙网络连接': ip('169.254.1.1'), 'vEthernet (WSL (Hyper-V firewall))': ip('172.20.0.1'), Meta: ip('198.18.0.1'), lo: ip('127.0.0.1', true),
    '以太网': ip('192.168.1.5'), Tailscale: ip('100.80.1.2'), 'ZeroTier One [abc]': ip('10.147.1.2'),
  }).map((a) => [a.address, a.vpn]), [['100.80.1.2', true], ['10.147.1.2', true], ['192.168.1.5', false]]);
});

test('加入：识别 IP、端口、完整邀请链接', () => {
  assert.equal(parseAddress(' 100.80.1.2 '), 'https://100.80.1.2:3443/');
  assert.equal(parseAddress('100.80.1.2：3653'), 'https://100.80.1.2:3653/');
  assert.equal(parseAddress('https://100.80.1.2:3443/?room=ABCD'), 'https://100.80.1.2:3443/?room=ABCD');
  assert.equal(parseAddress('play.example.com'), 'https://play.example.com/');
  for (const bad of ['', '你 好', 'javascript:alert(1)', 'file:///c:/x']) assert.equal(parseAddress(bad), null, bad);
});

test('其他网站不能操作启动页', async () => {
  assert.equal((await fetch(`${MENU}/api/create`, { method: 'POST', headers: { Origin: 'https://evil.example' } })).status, 403);
  assert.equal((await fetch(`${MENU}/api/create`, { method: 'POST' })).status, 403);
  const rebinding = request(`${MENU}/api/state`, { headers: { Host: 'evil.example:3965' } }).end();
  const [res] = await once(rebinding, 'response');
  res.resume();
  assert.equal(res.statusCode, 403);
  assert.equal((await state()).status, 'idle');
});

test('创建、检查地址、关闭、再创建；启动器被杀时服务器一起退出', async () => {
  assert.equal((await post('/api/create')).status, 'starting');
  await until(async () => (await state()).status !== 'starting');
  const s = await state();
  assert.equal(s.status, 'running', s.error);
  assert.ok(await up());
  assert.deepEqual(await post('/api/join', `https://localhost:${s.httpsPort}/?room=ABCD`), { url: `https://localhost:${s.httpsPort}/?room=ABCD` });
  assert.match((await post('/api/join', 'http://127.0.0.1:1')).error, /连不上/);
  assert.match((await post('/api/join', MENU)).error, /不是 BigWalk/);

  // 进入游戏：页面加载中或已开着时不再打开，关掉后可以再开
  const url = `http://localhost:${PORT}/`;
  assert.deepEqual(await post('/api/play'), { url });
  assert.deepEqual(await post('/api/play'), { open: true });
  const game = new WebSocket(`ws://localhost:${PORT}/page`);
  await once(game, 'open'); await sleep(100);
  assert.deepEqual(await post('/api/play'), { open: true });
  assert.deepEqual(await post('/api/play', 'again'), { url });
  game.close();
  await until(async () => !(await state()).gameOpen);
  const friend = new WebSocket(`ws://localhost:${PORT}/page`, { headers: { Host: 'x.trycloudflare.com' } });
  await once(friend, 'error'); // 经隧道进来的朋友不算本机页面
  assert.equal((await state()).gameOpen, false);
  assert.deepEqual(await post('/api/play'), { url });

  assert.equal((await post('/api/stop')).status, 'idle');
  assert.equal(await up(), false);
  await post('/api/create'); await post('/api/stop'); // 启动途中取消
  assert.equal((await state()).status, 'idle');

  // 选的人数一路传到关卡
  assert.match((await post('/api/create', '5')).error, /人数/);
  assert.equal((await post('/api/create', '3')).party, 3);
  await until(async () => (await state()).status === 'running');
  const player = new WebSocket(`ws://localhost:${PORT}/ws`), log: ServerMsg[] = [];
  player.on('message', (d) => log.push(JSON.parse(String(d))));
  await once(player, 'open');
  player.send(JSON.stringify({ t: 'hello', v: PROTOCOL_VERSION, name: 'A', room: null, token: null }));
  await until(async () => log.some((m) => m.t === 'balance'));
  assert.equal(log.find((m) => m.t === 'balance')!.size, 1);
  player.close();
  menu.kill();
  await until(async () => !await up());
});

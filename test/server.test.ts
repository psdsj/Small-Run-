import assert from 'node:assert/strict';
import { type ChildProcess, spawn } from 'node:child_process';
import { once } from 'node:events';
import { after, before, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import WebSocket from 'ws';
import { PROTOCOL_VERSION, type ServerMsg } from '../shared/protocol.ts';
import { environmentAt, environments, terrainHeight } from '../shared/world/terrain.ts';

const PORT = 3977;
let server: ChildProcess;
before(async () => {
  server = spawn(process.execPath, ['server/index.ts'], { env: { ...process.env, PORT: String(PORT) } });
  await once(server.stdout!, 'data');
});
after(() => server.kill());

type Of<T extends ServerMsg['t']> = Extract<ServerMsg, { t: T }>;
async function client() {
  const ws = new WebSocket(`ws://localhost:${PORT}/ws`), log: ServerMsg[] = [];
  ws.on('message', (d) => log.push(JSON.parse(d.toString())));
  ws.on('error', () => {});
  await once(ws, 'open');
  const last = <T extends ServerMsg['t']>(t: T) => log.findLast((m) => m.t === t) as Of<T> | undefined;
  const wait = async <T extends ServerMsg['t']>(t: T): Promise<Of<T>> => {
    for (let i = 0; i < 200; i++) { const m = last(t); if (m) return m; await sleep(10); }
    throw new Error(`没等到 ${t}`);
  };
  const hello = (room: string | null, token: string | null = null, v = PROTOCOL_VERSION) => ws.send(JSON.stringify({ t: 'hello', v, name: 'T', color: 1, room, token }));
  return { ws, last, wait, hello, send: (m: unknown) => ws.send(JSON.stringify(m)) };
}

test('错误房间码、错误版本被拒绝', async () => {
  const a = await client(); a.hello('ZZZZ');
  assert.equal((await a.wait('error')).code, 'no-room');
  const b = await client(); b.hello(null, null, 999);
  assert.equal((await b.wait('error')).code, 'version');
});

test('最多 12 人；离开后名单更新', async () => {
  const host = await client(); host.hello(null);
  const { room } = await host.wait('welcome');
  const guests = [];
  for (let i = 0; i < 11; i++) { const c = await client(); c.hello(room.toLowerCase()); await c.wait('welcome'); guests.push(c); }
  const extra = await client(); extra.hello(room);
  assert.equal((await extra.wait('error')).code, 'full');
  assert.equal((await host.wait('roster')).players.length, 12);
  guests[0].ws.close(); await sleep(100);
  assert.equal(host.last('roster')!.players.length, 11);
  host.ws.close(); for (const g of guests) g.ws.close();
});

test('狂发指令不能加速；断线后凭 token 回到原位', async () => {
  const a = await client(); a.hello(null);
  const w = await a.wait('welcome');
  const from = (await a.wait('s')).you;
  let seq = 0;
  const t0 = performance.now();
  while (performance.now() - t0 < 2000) { // 约 6 倍速发送
    a.send({ t: 'c', c: Array.from({ length: 6 }, () => [++seq, 1, 0, 1, Math.PI / 2 * 3, 0]) });
    await sleep(15);
  }
  const seconds = (performance.now() - t0) / 1000;
  const { you } = a.last('s')!;
  const dist = Math.hypot(you.x - from.x, you.z - from.z);
  assert.ok(dist > 6 && dist < 6.4 * (seconds + 0.5), `${seconds}s 移动了 ${dist}m`);
  a.ws.terminate(); await sleep(100);

  const b = await client(); b.hello(w.room, w.token);
  assert.equal((await b.wait('welcome')).id, w.id);
  const back = (await b.wait('s')).you;
  assert.ok(Math.hypot(back.x - from.x, back.z - from.z) > 5);
  b.ws.close();
});

test('畸形消息不会弄垮服务器', async () => {
  const a = await client(); a.hello(null);
  await a.wait('welcome');
  for (const m of [{ t: 'c', c: [[1, 0, null, 0, 0, 0], 'x', [1]] }, { t: 'c', c: 5 }, { t: 'c' }, { t: '??' }, [], 3]) a.send(m);
  const b = await client(); b.ws.send('not json'); await once(b.ws, 'close');
  const c = await client(); c.ws.send('null'); await once(c.ws, 'close');
  const d = await client(); d.hello(null);
  const s = await (await d.wait('welcome'), d.wait('s'));
  assert.ok(Number.isFinite(s.you.x));
  d.ws.close(); a.ws.close();
});

test('可以前往每个环境；无效的目的地被忽略', async () => {
  const a = await client(); a.hello(null);
  await a.wait('s');
  for (const [to, e] of environments.entries()) {
    a.send({ t: 'travel', to }); await sleep(150);
    const { you } = a.last('s')!;
    assert.equal(environmentAt(you.x), e);
    assert.ok(Math.abs(you.y - terrainHeight(you.x, you.z)) < 0.3);
  }
  const { x } = a.last('s')!.you;
  for (const to of [99, -1, 0.5, 'x', null]) a.send({ t: 'travel', to });
  await sleep(150);
  assert.equal(a.last('s')!.you.x, x);
  a.ws.close();
});

import assert from 'node:assert/strict';
import { test as nodeTest } from 'node:test';
import type { WebSocket } from 'ws';
import { packCommand, type ServerMsg, type WirePlayer } from '../shared/protocol.ts';
import { Btn } from '../shared/player/sim.ts';
import { DEV_TOOLS } from '../shared/flags.ts';
import { Rooms } from '../server/room.ts';

const test = (name: string, body: () => void | Promise<void>) => nodeTest(name, { skip: !DEV_TOOLS && 'main 分支没有模拟玩家' }, body);
type Of<T extends ServerMsg['t']> = Extract<ServerMsg, { t: T }>;
function setup() {
  const room = new Rooms().create();
  const join = () => {
    const log: ServerMsg[] = [], ws = { readyState: 1, OPEN: 1, close() {}, send: (d: string) => log.push(JSON.parse(d)) } as unknown as WebSocket, id = room.join(ws, 'T', 0, null);
    return { id, ws, log, last: <T extends ServerMsg['t']>(t: T) => log.findLast((m) => m.t === t) as Of<T> };
  };
  const me = join();
  room.receive(me.id!, me.ws, { t: 'bots', on: true });
  const bots = () => new Map(me.last('roster').players.filter((p) => p.bot).map((p) => [p.name, p.id]));
  const run = (seconds: number, each?: (p: Map<number, WirePlayer>) => void) => { for (let i = 0; i < seconds * 60; i++) { room.tick(i); if (i % 2) each?.(new Map(me.last('s').p.map((p) => [p[0], p]))); } };
  return { room, join, me, bots, run };
}

test('模拟玩家把每种动作都演示到', () => {
  const { me, bots, run } = setup(), ids = bots(), seen = new Set<string>();
  assert.equal(ids.size, 10);
  const at = (name: string) => ids.get(name)!;
  let top = 0, kicked = false, thrown = false, lift = 0, had = false;
  run(100, (p) => {
    const get = (n: string) => p.get(at(n))!;
    if (get('站蹲坐')[6] < 1.1) seen.add('坐');
    if (get('坐边缘')[6] < 1.1 && Math.abs(get('坐边缘')[2] - 3) < 0.05) seen.add('坐边缘');
    if (Math.abs(get('游泳')[2] + 0.95) < 0.05) seen.add('游泳');
    if (get('跳')[2] > 1.8) seen.add('跳');
    top = Math.max(top, get('摔晕')[2]);
    if (top > 7 && get('摔晕')[2] < 1.5 && get('摔晕')[6] < 1.1) seen.add('摔晕');
    const holding = get('踢球')[11] !== 0;
    if (had && !holding) { if (lift > 0.5) thrown = true; else kicked = true; }
    had = holding; lift = get('踢球')[12];
  });
  assert.deepEqual([...seen].sort(), ['坐', '坐边缘', '摔晕', '游泳', '跳'].sort());
  assert.ok(kicked && thrown, '应该既踢过也抛过');
  const said = new Set(me.log.filter((m) => m.t === 'chat').map((m) => (m as Of<'chat'>).text));
  for (const s of ['走', '跑', '蹲着走', '蹲着快走', '横着走', '横着跑', '倒退走', '倒退跑', '斜着走', '学飞机', '举双手', '蹲着跳', '踢球', '抛球']) assert.ok(said.has(s), `没演示：${s}`);
});

test('能抱起模拟玩家，放下后它会自己回岗位', () => {
  const { room, me, bots, run } = setup(), target = bots().get('站蹲坐')!;
  let seq = 0;
  const act = (seconds: number, f: () => { buttons?: number; mz?: number; yaw: number; pitch?: number }) => run(seconds, () => {
    for (let i = 0; i < 2; i++) room.receive(me.id!, me.ws, { t: 'c', c: [packCommand({ seq: ++seq, buttons: 0, mx: 0, mz: 0, pitch: 0, ...f() })] });
  });
  const see = (id: number) => me.last('s').p.find((p) => p[0] === id)!, toward = () => Math.atan2(see(me.id!)[1] - see(target)[1], see(me.id!)[3] - see(target)[3]);
  const gap = () => Math.hypot(see(me.id!)[1] - see(target)[1], see(me.id!)[3] - see(target)[3]);
  run(0.1); const home = see(target);
  act(6, () => ({ yaw: toward(), mz: gap() > 0.9 ? 1 : 0 }));
  act(0.3, () => ({ yaw: toward(), pitch: -0.3, buttons: Btn.Use }));
  assert.equal(see(target)[10], me.id);
  act(3, () => ({ yaw: Math.PI, mz: 1 })); // 抱着走开
  act(0.1, () => ({ yaw: Math.PI, buttons: Btn.Drop })); act(0.2, () => ({ yaw: Math.PI }));
  assert.equal(see(target)[10], 0);
  assert.ok(Math.hypot(see(target)[1] - home[1], see(target)[3] - home[3]) > 3);
  run(25);
  assert.ok(Math.hypot(see(target)[1] - home[1], see(target)[3] - home[3]) < 1.6);
});

test('“学你”跟着走远了也照样学，停手后回岗位', () => {
  const { room, me, bots, run } = setup(), id = bots().get('学你')!;
  let seq = 0;
  const act = (seconds: number, c: { buttons?: number; mz?: number }) => run(seconds, () => {
    for (let i = 0; i < 2; i++) room.receive(me.id!, me.ws, { t: 'c', c: [packCommand({ seq: ++seq, buttons: 0, mx: 0, mz: 0, yaw: 0, pitch: 0, ...c })] });
  });
  const see = () => me.last('s').p.find((p) => p[0] === id)!;
  run(0.1); const home = see(), off = () => Math.hypot(see()[1] - home[1], see()[3] - home[3]);
  act(3, { mz: 1 });
  assert.ok(off() > 3 && off() < 5, `走开 ${off()}`);
  act(1, { buttons: Btn.RaiseL }); assert.ok(see()[7] & Btn.RaiseL, '没跟着举手');
  act(1, { buttons: Btn.Crouch }); assert.ok(see()[6] < 1.6, '没跟着蹲');
  act(12, {}); assert.ok(off() < 1.6, `没回去 ${off()}`);
});

test('模拟玩家给真人让位，也能全部移走', async () => {
  const { room, join, me, bots } = setup(), guests = Array.from({ length: 11 }, join);
  assert.ok(guests.every((g) => g.id !== null));
  assert.equal(bots().size, 0);
  assert.equal(join().id, null);
  for (const g of guests) room.leave(g.id!, g.ws);
  await new Promise((ok) => setTimeout(ok, 550));
  room.receive(me.id!, me.ws, { t: 'bots', on: true });
  assert.equal(bots().size, 10);
  await new Promise((ok) => setTimeout(ok, 550));
  room.receive(me.id!, me.ws, { t: 'bots', on: false });
  assert.equal(bots().size, 0);
  room.leave(me.id!, me.ws);
  assert.ok(room.expired(performance.now() + 121_000));
});

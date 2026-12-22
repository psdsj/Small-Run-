import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { WebSocket } from 'ws';
import { Room } from '../server/room.ts';
import { FOG_SECONDS, INK_W, packInk, Pane, type Source, unpackInk } from '../shared/glass.ts';
import { pickTarget } from '../shared/interact.ts';
import { DOOR, GLASS, GROUND, propSpawns, roomAt, turnstileAt } from '../shared/level.ts';
import type { ServerMsg } from '../shared/protocol.ts';
import { Btn, type Command, type PlayerState } from '../shared/sim.ts';

const at = (side: number, u = 2, power = 1): Source => ({ side, u, v: 0.9, power });
const seconds = (p: Pane, hot: Source | null, ice: Source | null, max = 20) => { let n = 0; while (!p.ready && n < max * 60) { p.step(hot, ice); n++; } return n / 60; };
const wait = (p: Pane, s: number, hot: Source | null = null, ice: Source | null = null) => { for (let i = 0; i < s * 60; i++) p.step(hot, ice); };

test('起雾到可书写约 5 秒，与谁先到、站在哪里无关', () => {
  for (const u of [0, 2, 4]) {
    const together = seconds(new Pane(), at(-1, u), at(1, u));
    const iceFirst = new Pane(); wait(iceFirst, 10, null, at(1, u));
    const hotFirst = new Pane(); wait(hotFirst, 10, at(-1, u), null);
    const all = [together, seconds(iceFirst, at(-1, u), at(1, u)), seconds(hotFirst, at(-1, u), at(1, u))];
    console.log(`u=${u} 同时/冰先/壶先：${all.map((s) => s.toFixed(2)).join(' ')} 秒`);
    for (const s of all) assert.ok(Math.abs(s - FOG_SECONDS) < 0.2, `${s}`);
  }
});

test('只有一件、或两件在同一侧，都不会起雾', () => {
  for (const [hot, ice] of [[at(-1), null], [null, at(1)], [at(1), at(1)]] as const) {
    const p = new Pane(); wait(p, 30, hot, ice);
    assert.equal(Math.max(...p.film), 0);
  }
});

test('道具拿开后仍可书写一阵，之后散去；再起雾时旧笔迹重新显出', () => {
  const p = new Pane(); seconds(p, at(-1), at(1));
  p.apply([1000, 1000, 1500, 1000, 0]);
  const spot = 100 * INK_W + 120;
  assert.equal(p.ink[spot], 255);
  wait(p, 45); assert.ok(p.canWrite(2, 1), '45 秒时应仍可写');
  wait(p, 300); assert.ok(!p.ready && Math.max(...p.film) === 0);
  assert.equal(p.ink[spot], 255);
  assert.ok(seconds(p, at(-1), at(1)) < 5.4);
  p.apply([1000, 1000, 1500, 1000, 1]);
  assert.equal(p.ink[spot], 0); assert.ok(!p.canWrite(1.2, 1));
  wait(p, 5, at(-1), at(1)); assert.ok(p.canWrite(1.2, 1), '擦过的地方应能重新起雾');
  p.apply([100, 100, 3900, 1800, 0]);
  const copy = new Uint8Array(p.ink.length); unpackInk(packInk(p.ink), copy);
  assert.deepEqual(copy, p.ink);
});

/** 1 号在 A 房、2 号在 B 房，面对玻璃 */
function setup() {
  const room = new Room('TEST'), log: ServerMsg[][] = [[], []];
  const ps = [0, 1].map((i) => {
    const ws = { OPEN: 1, readyState: 1, close() {}, send: (d: string) => { const m = JSON.parse(d) as ServerMsg; if (m.t !== 's') log[i].push(m); } } as unknown as WebSocket;
    return { ws, id: room.join(ws, `P${i}`, i, null)!, seq: 0, cmd: { buttons: 0, mx: 0, mz: 0, yaw: i ? Math.PI / 2 : -Math.PI / 2, pitch: 0 } as Omit<Command, 'seq'> };
  });
  const inner = room as unknown as { world: Map<number, PlayerState>; props: { id: number; x: number; y: number; z: number; r: number; vx: number; vy: number; vz: number; holder: number; asleep: boolean }[]; pane: Pane };
  const state = (i: number) => inner.world.get(ps[i].id)!;
  const run = (s: number) => { for (let t = 0; t < s * 60; t++) { for (const p of ps) room.receive(p.id, p.ws, { t: 'c', c: [[++p.seq, p.cmd.buttons, p.cmd.mx, p.cmd.mz, p.cmd.yaw, p.cmd.pitch]] }); room.tick(); } };
  const put = (i: number, x: number, z = GLASS.z) => Object.assign(state(i), { x, y: GROUND + 0.1, z, vx: 0, vz: 0 });
  const hold = (i: number, kind: string, nth = 0) => { const b = inner.props.filter((_, k) => propSpawns[k].kind === kind)[nth]; b.holder = ps[i].id; state(i).holding = -b.id; };
  const drop = (i: number) => { inner.props[-state(i).holding - 1].holder = 0; state(i).holding = 0; };
  put(0, -0.8); put(1, 0.8); run(0.1);
  return { room, ps, log, inner, state, run, put, hold, drop };
}

test('整个流程：拿起道具、起雾、书写、对面收到、用布擦掉', () => {
  const g = setup(), { pane } = g.inner;
  g.ps[0].cmd.buttons = Btn.Use; g.run(0.5);
  assert.ok(pane.ink.every((v) => !v), '没起雾时写不上');
  g.ps[0].cmd.buttons = 0;
  g.hold(0, 'kettle'); g.hold(1, 'ice');
  g.run(4.5); assert.equal(pane.ready, false);
  g.run(1); assert.equal(pane.ready, true);
  g.drop(0); g.run(0.1);
  g.ps[0].cmd.buttons = Btn.Use;
  for (let i = 0; i < 30; i++) { g.ps[0].cmd.yaw += 0.01; g.run(1 / 60); }
  g.ps[0].cmd.buttons = 0; g.run(0.1);
  const count = () => pane.ink.reduce((n, v) => n + (v > 128 ? 1 : 0), 0);
  assert.ok(count() > 40, `只写了 ${count()} 格`);
  const mirror = new Pane();
  for (const m of g.log[1]) if (m.t === 'ink') for (const s of m.s) mirror.apply(s);
  assert.deepEqual(mirror.ink, pane.ink, '对面看到的笔迹应与服务器一致');
  g.hold(0, 'cloth'); g.ps[0].cmd.yaw = -Math.PI / 2 - 0.1; g.ps[0].cmd.buttons = Btn.Use;
  for (let i = 0; i < 60; i++) { g.ps[0].cmd.yaw += 0.01; g.run(1 / 60); }
  assert.equal(count(), 0);
});

test('文字聊天、抓取、抛掷、放下队友都过不了玻璃', () => {
  const g = setup();
  g.room.receive(g.ps[0].id, g.ps[0].ws, { t: 'chat', text: '密码是 7' });
  assert.ok(g.log[0].some((m) => m.t === 'chat')); assert.ok(!g.log[1].some((m) => m.t === 'chat'));
  const eye = { ...g.state(0), x: -0.4 }, other = { ...g.state(1), x: 0.4 };
  assert.equal(pickTarget(eye, -Math.PI / 2, -0.2, [other], []), 0);
  assert.equal(pickTarget({ ...eye, x: -1.5 }, -Math.PI / 2, -0.2, [{ ...other, x: -0.5 }], []), other.id, '同一间里照常能抓');

  for (const b of g.inner.props) for (const y of [0.9, 1.5, 2.2]) {
    Object.assign(b, { x: -1.5, y: GROUND + y, z: GLASS.z + 0.3, vx: 13, vy: 1, vz: 0, holder: 0, asleep: false });
    for (let t = 0; t < 60; t++) { g.room.tick(); assert.ok(b.x < 0, `物品 ${b.id} 穿过了玻璃`); }
    Object.assign(b, { x: 0, z: -40, asleep: true });
  }
  g.put(0, -0.31); g.state(0).holding = g.ps[1].id; g.state(1).held = g.ps[0].id; g.run(0.1);
  g.ps[0].cmd.buttons = Btn.Drop; g.run(0.05); g.ps[0].cmd.buttons = 0; g.run(0.5);
  assert.equal(g.state(0).holding, 0);
  assert.equal(roomAt(g.state(1).x, g.state(1).y, g.state(1).z), 1, '队友应还在 A 房');
});

test('转门：进出都卸下手里的东西，留在来的那一侧；空手照常通过', () => {
  for (const side of [-1, 1]) for (const kind of ['torch', 'radio', 'ball', 'cloth', 'kettle']) for (const inward of [true, false]) {
    const g = setup(), dir = inward ? 1 : -1;
    g.put(0, side * 3, DOOR.z - dir * 2); g.state(0).y = GROUND + 0.1;
    g.hold(0, kind, kind === 'ball' ? 6 : 0); // 最大的球
    const b = g.inner.props[-g.state(0).holding - 1];
    Object.assign(g.ps[0].cmd, { yaw: inward ? Math.PI : 0, mz: 1, buttons: Btn.Run }); g.run(1.6);
    g.ps[0].cmd.mz = 0; g.run(1);
    const s = g.state(0), what = `${kind} ${side} ${inward ? '进' : '出'}`;
    assert.ok((s.z - DOOR.z) * dir > 0.9, `${what}：没走过去，停在 ${s.x} ${s.z}`);
    assert.equal(s.holding, 0, what);
    assert.equal(roomAt(b.x, b.y, b.z) === 0, inward, `${what}：东西落在了 ${b.x} ${b.y} ${b.z}`);
    assert.ok(Math.hypot(b.x - side * 3, b.z - DOOR.z) < 3.5, `${what}：离门口太远 ${b.x} ${b.z}`);
  }
});

test('转门：抱着的队友留在门外，他手里的东西也带不进去；东西扔不进、隔门抓不到', () => {
  const g = setup();
  g.put(0, -3, DOOR.z - 2); g.hold(1, 'radio');
  const radio = g.inner.props[-g.state(1).holding - 1];
  g.state(0).holding = g.ps[1].id; g.state(1).held = g.ps[0].id;
  Object.assign(g.ps[0].cmd, { yaw: Math.PI, mz: 1 }); g.run(2.2); g.ps[0].cmd.mz = 0; g.run(0.2);
  const zone = (o: { x: number; y: number; z: number }) => roomAt(o.x, o.y, o.z);
  assert.equal(zone(g.state(0)), 1); assert.equal(g.state(1).held, 0); assert.equal(zone(g.state(1)), 0); assert.equal(zone(radio), 0);

  for (const b of g.inner.props) for (const x of [-3.6, -3, -2.4]) {
    Object.assign(b, { x, y: GROUND + 1.2, z: DOOR.z - 1.8, vx: 0, vy: 1, vz: 13, holder: 0, asleep: false });
    for (let t = 0; t < 60; t++) { g.room.tick(); assert.equal(zone(b), 0, `物品 ${b.id} 飞进了房间`); }
    Object.assign(b, { x: 0, z: -40, asleep: true });
  }
  const prop = { id: 1, x: -3.5, y: GROUND + 1, z: DOOR.z - 0.8, r: 0.12, holder: 0 };
  for (const z of [DOOR.z + 0.4, DOOR.z + 0.1]) {
    const me = { ...g.state(0), x: -3.5, y: GROUND + 0.1, z };
    assert.equal(turnstileAt(me.x, me.y, me.z), -3); assert.equal(pickTarget(me, 0, -0.35, [], [prop]), 0);
  }
  assert.equal(pickTarget({ ...g.state(0), x: -3.5, y: GROUND, z: DOOR.z - 1.7 }, Math.PI, -0.35, [], [prop]), -1, '门外照常能抓');
});

test('从门走得进房间', () => {
  const g = setup();
  g.put(0, -3, 16.5); g.state(0).y = GROUND; g.ps[0].cmd.yaw = Math.PI; g.ps[0].cmd.mz = 1; g.run(2);
  assert.equal(roomAt(g.state(0).x, g.state(0).y, g.state(0).z), 1);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { WebSocket } from 'ws';
import type { FogGlassRun } from '../server/levels/fog-glass.ts';
import { Room } from '../server/room.ts';
import { defaultConfig, PARAMS, setParam } from '../shared/levels/fog-glass/config.ts';
import { INK_W, packInk, Pane, type Source, sourceAt, unpackInk } from '../shared/levels/fog-glass/pane.ts';
import { pickTarget, pickTurnstile } from '../shared/player/interact.ts';
import { DOOR, GLASS } from '../shared/levels/fog-glass/layout.ts';
import { propSpawns, roomAt } from '../shared/world/map.ts';
import { GROUND } from '../shared/world/terrain.ts';
import type { ServerMsg } from '../shared/protocol.ts';
import { Btn, type Command, type PlayerState } from '../shared/player/sim.ts';

const at = (side: number, u = 1): Source => ({ side, u, v: 0.9 });
const wait = (p: Pane, s: number, hot: Source | null = null, ice: Source | null = null) => { for (let i = 0; i < Math.round(s * 60); i++) p.step(hot, ice); };
const seconds = (p: Pane, u = 1) => { let n = 0; while (!p.ready && n < 6000) { p.step(at(-1, u), at(1, u)); n++; } return n / 60; };
const near = (a: number, b: number, eps = 0.05) => assert.ok(Math.abs(a - b) <= eps, `${a} ≉ ${b}`);
const thickest = (p: Pane) => Math.max(...p.film);

test('起雾恰好用时 fogSeconds，与站位、谁先到无关', () => {
  for (const fogSeconds of [5, 2]) for (const u of [0, 1, 2]) for (const early of [null, 'hot', 'ice']) {
    const p = new Pane({ ...defaultConfig(), fogSeconds });
    if (early) wait(p, 10, early === 'hot' ? at(-1, u) : null, early === 'ice' ? at(1, u) : null);
    near(seconds(p, u), fogSeconds);
  }
});

test('缺一件、同一侧、放反、先后靠近但不同时，都不会起雾', () => {
  for (const [hot, ice] of [[at(-1), null], [null, at(1)], [at(1), at(1)], [at(-1), at(-1)], [at(1), at(-1)]] as const) {
    const p = new Pane(); wait(p, 20, hot, ice); assert.equal(thickest(p), 0);
  }
  const p = new Pane(); wait(p, 10, at(-1)); wait(p, 10, null, at(1)); assert.equal(thickest(p), 0);
  const { nearDistance } = defaultConfig();
  for (const [gap, works] of [[nearDistance - 0.02, true], [nearDistance + 0.02, false], [1.5, false]] as const) {
    assert.equal(!!sourceAt({ x: -GLASS.half - gap, y: GROUND + 1.2, z: GLASS.z }, nearDistance), works, `${gap}m`);
  }
});

test('道具离开后立即停止起雾，停留 holdSeconds，再用 fadeSeconds 散去', () => {
  const p = new Pane({ ...defaultConfig(), holdSeconds: 6, fadeSeconds: 4 });
  wait(p, 2.5, at(-1), at(1));
  const half = Float32Array.from(p.film);
  wait(p, 3, at(-1)); assert.deepEqual(p.film, half, '只剩一件时不应继续变浓');
  seconds(p); const full = thickest(p);
  wait(p, 5.9); assert.equal(thickest(p), full, '停留期间不应变淡'); assert.ok(p.canWrite(1, 1));
  wait(p, 2.1); near(thickest(p), 0.5); 
  wait(p, 2.1); assert.equal(thickest(p), 0); assert.ok(!p.ready);
});

test('写过的地方不再起雾；布擦掉后须两件道具都在才重新起雾', () => {
  const p = new Pane(); seconds(p);
  p.apply([1000, 1000, 1500, 1000, 0, 14]);
  const spot = 100 * INK_W + 120;
  wait(p, 10, at(-1), at(1)); assert.equal(p.ink[spot], 255);
  p.apply([1000, 1000, 1500, 1000, 1, 140]);
  assert.equal(p.ink[spot], 0); assert.ok(!p.canWrite(1.2, 1));
  wait(p, 10); assert.ok(!p.canWrite(1.2, 1), '没有道具不应自己起雾');
  wait(p, 5, at(-1), at(1)); assert.ok(p.canWrite(1.2, 1));
  p.apply([100, 100, 1900, 1800, 0, 14]);
  const copy = new Uint8Array(p.ink.length); unpackInk(packInk(p.ink), copy);
  assert.deepEqual(copy, p.ink);
});

test('参数越界会被夹住，非法名称被拒绝', () => {
  const c = defaultConfig();
  assert.ok(setParam(c, 'fogSeconds', 1e9)); assert.equal(c.fogSeconds, PARAMS.fogSeconds.max);
  for (const [k, v] of [['__proto__', 1], ['toString', 1], ['nope', 1], ['fogSeconds', NaN], ['fogSeconds', '3'], [5, 5]]) assert.ok(!setParam(c, k, v));
});

/** 1 号在 A 房、2 号在 B 房，面对玻璃 */
function setup() {
  const room = new Room('TEST'), log: ServerMsg[][] = [[], []];
  const ps = [0, 1].map((i) => {
    const ws = { OPEN: 1, readyState: 1, close() {}, send: (d: string) => { const m = JSON.parse(d) as ServerMsg; if (m.t !== 's') log[i].push(m); } } as unknown as WebSocket;
    return { ws, id: room.join(ws, `P${i}`, i, null)!, seq: 0, cmd: { buttons: 0, mx: 0, mz: 0, yaw: i ? Math.PI / 2 : -Math.PI / 2, pitch: 0 } as Omit<Command, 'seq'> };
  });
  const inner = room as unknown as { world: Map<number, PlayerState>; props: { id: number; x: number; y: number; z: number; r: number; vx: number; vy: number; vz: number; holder: number; asleep: boolean }[]; levels: [FogGlassRun] }, { pane } = inner.levels[0];
  const state = (i: number) => inner.world.get(ps[i].id)!;
  const run = (s: number) => { for (let t = 0; t < s * 60; t++) { for (const p of ps) room.receive(p.id, p.ws, { t: 'c', c: [[++p.seq, p.cmd.buttons, p.cmd.mx, p.cmd.mz, p.cmd.yaw, p.cmd.pitch]] }); room.tick(); } };
  const put = (i: number, x: number, z = GLASS.z) => Object.assign(state(i), { x, y: GROUND + 0.1, z, vx: 0, vz: 0 });
  const hold = (i: number, kind: string, nth = 0) => { const b = inner.props.filter((_, k) => propSpawns[k].kind === kind)[nth]; b.holder = ps[i].id; state(i).holding = -b.id; };
  const drop = (i: number) => { inner.props[-state(i).holding - 1].holder = 0; state(i).holding = 0; };
  put(0, -0.8); put(1, 0.8); run(0.1);
  return { room, ps, log, inner, pane, state, run, put, hold, drop };
}

test('整个流程：拿起道具、起雾、书写、对面收到、用布擦掉', () => {
  const g = setup(), { pane } = g;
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

test('B 房写不了也擦不了；道具拿在手里但离玻璃远时不起雾', () => {
  const g = setup(), { pane } = g;
  g.put(0, -1.7); g.put(1, 1.7); g.hold(0, 'kettle'); g.hold(1, 'ice'); g.run(8);
  assert.equal(Math.max(...pane.film), 0);
  g.put(0, -0.8); g.put(1, 0.8); g.run(5.3); assert.ok(pane.ready);
  g.drop(1); g.run(0.1); g.ps[1].cmd.buttons = Btn.Use;
  for (let i = 0; i < 30; i++) { g.ps[1].cmd.yaw += 0.01; g.run(1 / 60); }
  assert.ok(pane.ink.every((v) => !v));
  g.ps[1].cmd.buttons = 0; g.run(0.1); g.hold(1, 'cloth'); g.ps[1].cmd.buttons = Btn.Use; g.run(0.5);
  assert.equal(Math.min(...pane.film), 1);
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

test('转门：点一下到另一侧，手里的东西留在来的那一侧', () => {
  for (const side of [-1, 1]) for (const kind of ['torch', 'radio', 'ball', 'cloth', 'kettle']) for (const inward of [true, false]) {
    const g = setup(), dir = inward ? 1 : -1;
    g.put(0, side * 3, DOOR.z - dir * 1.3); g.state(0).y = GROUND + 0.1;
    g.hold(0, kind, kind === 'ball' ? 6 : 0); // 最大的球
    const b = g.inner.props[-g.state(0).holding - 1];
    Object.assign(g.ps[0].cmd, { yaw: inward ? Math.PI : 0, buttons: Btn.Use }); g.run(0.5);
    g.ps[0].cmd.buttons = 0; g.run(1);
    const s = g.state(0), what = `${kind} ${side} ${inward ? '进' : '出'}`;
    assert.ok((s.z - DOOR.z) * dir > 0.9, `${what}：没走过去，停在 ${s.x} ${s.z}`);
    assert.ok((s.z - DOOR.z) * dir < 1.5, `${what}：按着不放不应反复穿过`);
    assert.equal(g.log[1].filter((m) => m.t === 'spin').length, 1, '转门应转一次，对面也看得到');
    assert.equal(s.holding, 0, what);
    assert.equal(roomAt(b.x, b.y, b.z) === 0, inward, `${what}：东西落在了 ${b.x} ${b.y} ${b.z}`);
    assert.ok(Math.hypot(b.x - side * 3, b.z - DOOR.z) < 3.5, `${what}：离门口太远 ${b.x} ${b.z}`);
  }
});

test('转门：抱着的队友留在门外，他手里的东西也带不进去；东西扔不进、隔门抓不到', () => {
  const g = setup();
  g.put(0, -3, DOOR.z - 1.3); g.hold(1, 'radio');
  const radio = g.inner.props[-g.state(1).holding - 1];
  g.state(0).holding = g.ps[1].id; g.state(1).held = g.ps[0].id;
  Object.assign(g.ps[0].cmd, { yaw: Math.PI, buttons: Btn.Use }); g.run(0.1); g.ps[0].cmd.buttons = 0; g.run(0.3);
  const zone = (o: { x: number; y: number; z: number }) => roomAt(o.x, o.y, o.z);
  assert.equal(zone(g.state(0)), 1); assert.equal(g.state(1).held, 0); assert.equal(zone(g.state(1)), 0); assert.equal(zone(radio), 0);

  for (const b of g.inner.props) for (const x of [-3.6, -3, -2.4]) {
    Object.assign(b, { x, y: GROUND + 1.2, z: DOOR.z - 1.8, vx: 0, vy: 1, vz: 13, holder: 0, asleep: false });
    for (let t = 0; t < 60; t++) { g.room.tick(); assert.equal(zone(b), 0, `物品 ${b.id} 飞进了房间`); }
    Object.assign(b, { x: 0, z: -40, asleep: true });
  }
  const prop = { id: 1, x: -3.5, y: GROUND + 1, z: DOOR.z - 0.8, r: 0.12, holder: 0 };
  assert.equal(pickTarget({ ...g.state(0), x: -3.5, y: GROUND + 0.1, z: DOOR.z + 0.96 }, 0, -0.35, [], [{ ...prop, z: DOOR.z - 0.3 }]), 0);
  assert.equal(pickTarget({ ...g.state(0), x: -3.5, y: GROUND, z: DOOR.z - 1.7 }, Math.PI, -0.35, [], [prop]), -1, '门外照常能抓');
});

test('转门：走不过去；太远、没对准或从侧面都点不到', () => {
  for (const x of [-3.6, -3, -2.4]) for (const dir of [1, -1]) {
    const g = setup(); g.put(0, x, DOOR.z - dir * 1.5);
    Object.assign(g.ps[0].cmd, { yaw: dir > 0 ? Math.PI : 0, mz: 1, buttons: Btn.Run | Btn.Jump }); g.run(2);
    assert.ok((g.state(0).z - DOOR.z) * dir < -DOOR.hz, `${x} ${dir} 走过去了`);
  }
  const at = (x: number, z: number, yaw: number, pitch = 0) => pickTurnstile({ x, y: GROUND, z, h: 1.5 }, yaw, pitch);
  assert.equal(at(-3, DOOR.z - 1, Math.PI), 0); assert.equal(at(3, DOOR.z + 1, 0), 1);
  assert.equal(at(-3, DOOR.z - 2.5, Math.PI), -1, '太远');
  assert.equal(at(-3, DOOR.z - 1, 0), -1, '背对');
  assert.equal(at(-3, DOOR.z - 1, Math.PI, 1.3), -1, '看着门楣上方');
  assert.equal(at(-1.6, DOOR.z - 0.4, Math.PI / 2), -1, '侧面');
});

test('转门：踩在头上的人留在原处', () => {
  const g = setup(); g.put(0, -3, DOOR.z - 1.3); g.state(0).y = GROUND;
  Object.assign(g.state(1), { x: -3, y: GROUND + 1.5, z: DOOR.z - 1.3, vx: 0, vz: 0 }); g.run(0.1);
  assert.equal(g.state(1).ride, g.ps[0].id);
  Object.assign(g.ps[0].cmd, { yaw: Math.PI, buttons: Btn.Use }); g.run(0.1); g.ps[0].cmd.buttons = 0; g.run(1);
  const [a, b] = [g.state(0), g.state(1)];
  assert.deepEqual([roomAt(a.x, a.y, a.z), roomAt(b.x, b.y, b.z)], [1, 0]);
});

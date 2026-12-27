import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { WebSocket } from 'ws';
import type { FogGlassRun } from '../server/levels/fog-glass.ts';
import { Room } from '../server/room.ts';
import { defaultConfig, PARAMS, setParam } from '../shared/levels/fog-glass/config.ts';
import { INK_W, packInk, Pane, type Source, sourceAt, unpackInk } from '../shared/levels/fog-glass/pane.ts';
import { DEV_TOOLS } from '../shared/flags.ts';
import { pickTarget } from '../shared/player/interact.ts';
import { GLASS } from '../shared/levels/fog-glass/layout.ts';
import { propSpawns, roomAt } from '../shared/world/map.ts';
import { GROUND } from '../shared/world/terrain.ts';
import type { ServerMsg } from '../shared/protocol.ts';
import { Btn, type Command, type PlayerState } from '../shared/player/sim.ts';

const at = (side: number, u = 1): Source => ({ side, u, v: 0.9 });
const wait = (p: Pane, s: number, hot: Source | null = null, ice: Source | null = null) => { for (let i = 0; i < Math.round(s * 60); i++) p.step(hot, ice); };
const full = (p: Pane) => p.film.every((f) => f > 0.999);
const seconds = (p: Pane, u = 1) => { let n = 0; while (!full(p) && n < 6000) { p.step(at(-1, u), at(1, u)); n++; } return n / 60; };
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
    assert.equal(!!sourceAt({ x: GLASS.x - GLASS.half - gap, y: GROUND + 1.2, z: GLASS.z }, nearDistance), works, `${gap}m`);
  }
});

test('道具离开后立即停止起雾，停留 holdSeconds，再用 fadeSeconds 散去', () => {
  const p = new Pane({ ...defaultConfig(), holdSeconds: 6, fadeSeconds: 4 });
  wait(p, 2.5, at(-1), at(1));
  const half = Float32Array.from(p.film);
  wait(p, 3, at(-1)); assert.deepEqual(p.film, half, '只剩一件时不应继续变浓');
  seconds(p); const most = thickest(p);
  wait(p, 5.9); assert.equal(thickest(p), most, '停留期间不应变淡'); assert.ok(p.canWrite(1, 1));
  wait(p, 2.1); near(thickest(p), 0.5); 
  wait(p, 2.1); assert.equal(thickest(p), 0); assert.ok(!p.canWrite(1, 1));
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
    return { ws, id: room.join(ws, `P${i}`, null)!, seq: 0, cmd: { buttons: 0, mx: 0, mz: 0, yaw: i ? Math.PI / 2 : -Math.PI / 2, pitch: 0 } as Omit<Command, 'seq'> };
  });
  const inner = room as unknown as { world: Map<number, PlayerState>; props: { id: number; x: number; y: number; z: number; r: number; vx: number; vy: number; vz: number; holder: number; asleep: boolean }[]; levels: [FogGlassRun] }, { pane } = inner.levels[0];
  const state = (i: number) => inner.world.get(ps[i].id)!;
  const run = (s: number) => { for (let t = 0; t < s * 60; t++) { for (const p of ps) room.receive(p.id, p.ws, { t: 'c', c: [[++p.seq, p.cmd.buttons, p.cmd.mx, p.cmd.mz, p.cmd.yaw, p.cmd.pitch]] }); room.tick(); } };
  const put = (i: number, x: number, z = GLASS.z) => Object.assign(state(i), { x, y: GROUND + 0.1, z, vx: 0, vz: 0 });
  const hold = (i: number, kind: string, nth = 0) => { const b = inner.props.filter((_, k) => propSpawns[k].kind === kind)[nth]; b.holder = ps[i].id; state(i).holding = -b.id; };
  const drop = (i: number) => { inner.props[-state(i).holding - 1].holder = 0; state(i).holding = 0; };
  put(0, GLASS.x - 0.8); put(1, GLASS.x + 0.8);
  (room as unknown as { setDoors(i: number, shut: boolean): void }).setDoors(0, true); run(0.1); // 关着门才隔音
  return { room, ps, log, inner, pane, state, run, put, hold, drop };
}

test('整个流程：拿起道具、起雾、书写、对面收到、用布擦掉', () => {
  const g = setup(), { pane } = g;
  g.ps[0].cmd.buttons = Btn.Use; g.run(0.5);
  assert.ok(pane.ink.every((v) => !v), '没起雾时写不上');
  g.ps[0].cmd.buttons = 0;
  g.hold(0, 'kettle'); g.hold(1, 'ice');
  g.run(4.5); assert.equal(full(pane), false);
  g.run(1); assert.equal(full(pane), true);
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

test('空手按左键或右键都能写，雾没凝满也能写；拿着布按右键只是放下', () => {
  for (const button of [Btn.Use, Btn.Drop]) {
    const g = setup(), { pane } = g, count = () => pane.ink.reduce((n, v) => n + (v > 128 ? 1 : 0), 0);
    g.hold(0, 'kettle'); g.hold(1, 'ice'); g.run(3); g.drop(0); g.drop(1); g.run(0.1);
    assert.ok(!full(pane));
    g.ps[0].cmd.buttons = button;
    for (let i = 0; i < 30; i++) { g.ps[0].cmd.yaw += 0.01; g.run(1 / 60); }
    g.ps[0].cmd.buttons = 0; g.run(0.1);
    const wrote = count(); assert.ok(wrote > 40, `只写了 ${wrote} 格`);
    g.hold(0, 'cloth'); g.ps[0].cmd.buttons = Btn.Drop; g.run(0.1); g.ps[0].cmd.buttons = 0; g.run(0.1);
    assert.equal(g.state(0).holding, 0); assert.equal(count(), wrote);
  }
});

test('测试用的立即起雾：整面凝满、笔迹清空，所有人同步，之后照常消散', () => {
  const g = setup(), { pane } = g, fog = () => g.room.receive(g.ps[0].id, g.ps[0].ws, { t: 'fog' });
  g.inner.levels[0].receive({ t: 'tune', key: 'holdSeconds', value: 1 }); g.inner.levels[0].receive({ t: 'tune', key: 'fadeSeconds', value: 1 });
  fog();
  if (!DEV_TOOLS) { assert.equal(thickest(pane), 0); return; }
  g.run(0.2); assert.ok(full(pane));
  g.ps[0].cmd.buttons = Btn.Use; g.run(0.1); g.ps[0].cmd.buttons = 0;
  assert.ok(pane.ink.some((v) => v)); fog(); g.run(0.2);
  const mirror = new Pane();
  for (const m of g.log[1]) if (m.t === 'pane') unpackInk(m.ink, mirror.ink); else if (m.t === 'ink') for (const s of m.s) mirror.apply(s);
  assert.ok(pane.ink.every((v) => !v)); assert.deepEqual(mirror.ink, pane.ink);
  g.run(2.2); assert.equal(thickest(pane), 0);
});

test('B 房写不了也擦不了；道具拿在手里但离玻璃远时不起雾', () => {
  const g = setup(), { pane } = g;
  g.put(0, GLASS.x - 1.7); g.put(1, GLASS.x + 1.7); g.hold(0, 'kettle'); g.hold(1, 'ice'); g.run(8);
  assert.equal(Math.max(...pane.film), 0);
  g.put(0, GLASS.x - 0.8); g.put(1, GLASS.x + 0.8); g.run(5.3); assert.ok(full(pane));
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
  const eye = { ...g.state(0), x: GLASS.x - 0.4 }, other = { ...g.state(1), x: GLASS.x + 0.4 };
  assert.equal(pickTarget(eye, -Math.PI / 2, -0.2, [other], []), 0);
  assert.equal(pickTarget({ ...eye, x: GLASS.x - 1.5 }, -Math.PI / 2, -0.2, [{ ...other, x: GLASS.x - 0.5 }], []), other.id, '同一间里照常能抓');

  for (const b of g.inner.props) for (const y of [0.9, 1.5, 2.2]) {
    Object.assign(b, { x: GLASS.x - 1.5, y: GROUND + y, z: GLASS.z + 0.3, vx: 13, vy: 1, vz: 0, holder: 0, asleep: false });
    for (let t = 0; t < 60; t++) { g.room.tick(); assert.ok(b.x < GLASS.x, `物品 ${b.id} 穿过了玻璃`); }
    Object.assign(b, { x: GLASS.x, z: -40, asleep: true });
  }
  g.put(0, GLASS.x - 0.31); g.state(0).holding = g.ps[1].id; g.state(1).held = g.ps[0].id; g.run(0.1);
  g.ps[0].cmd.buttons = Btn.Drop; g.run(0.05); g.ps[0].cmd.buttons = 0; g.run(0.5);
  assert.equal(g.state(0).holding, 0);
  assert.equal(roomAt(g.state(1).x, g.state(1).y, g.state(1).z), 1, '队友应还在 A 房');
});


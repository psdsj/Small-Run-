import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { WebSocket } from 'ws';
import type { FogGlassRun } from '../server/levels/fog-glass.ts';
import type { LiveProp } from '../server/props.ts';
import { Room } from '../server/room.ts';
import { DOOR, GLASS, inside, SCREENS, SLOTS, TILES } from '../shared/levels/fog-glass/layout.ts';
import { SYMBOLS, trace } from '../shared/levels/fog-glass/symbols.ts';
import type { ServerMsg } from '../shared/protocol.ts';
import { Btn, type Command, type PlayerState } from '../shared/player/sim.ts';
import { roomAt, solids } from '../shared/world/map.ts';
import { GROUND, terrainHeight } from '../shared/world/terrain.ts';

/** count 个玩家；默认 0 号在 A 房，1 号在 B 房 */
function setup(places: [number, number][] = [[-2, 22], [3, 22]]) {
  const room = new Room('TEST'), log: ServerMsg[] = [];
  const ps = places.map((_, i) => {
    const ws = { OPEN: 1, readyState: 1, close() {}, send: (d: string) => { if (!i) log.push(JSON.parse(d)); } } as unknown as WebSocket;
    return { ws, id: room.join(ws, `P${i}`, i, null)!, seq: 0, cmd: { buttons: 0, mx: 0, mz: 0, yaw: -Math.PI / 2, pitch: -0.3 } as Omit<Command, 'seq'> };
  });
  const inner = room as unknown as { world: Map<number, PlayerState>; props: LiveProp[]; levels: [FogGlassRun] }, { puzzle } = inner.levels[0].quiz;
  const state = (i: number) => inner.world.get(ps[i].id)!;
  const run = (s: number) => { for (let t = 0; t < s * 60; t++) { for (const p of ps) room.receive(p.id, p.ws, { t: 'c', c: [[++p.seq, p.cmd.buttons, p.cmd.mx, p.cmd.mz, p.cmd.yaw, p.cmd.pitch]] }); room.tick(); } };
  const put = (i: number, x: number, z: number) => Object.assign(state(i), { x, y: roomAt(x, GROUND + 1, z) ? GROUND + 0.1 : terrainHeight(x, z), z, vx: 0, vz: 0 });
  const tiles = inner.props.filter((b) => b.spawn.kind === 'tile');
  const tap = (i: number, b: number) => { ps[i].cmd.buttons = b; run(0.05); ps[i].cmd.buttons = 0; run(0.1); };
  /** 1 号像真人一样：走到架子前抓牌，走到槽前轻点右键放下 */
  const place = (symbol: number, slot: number) => {
    const b = tiles[symbol];
    if (b.x > 5.7) put(1, 5.5, b.z); else put(1, b.x, b.z - 0.8);
    const s = state(1), dx = b.x - s.x, dz = b.z - s.z;
    Object.assign(ps[1].cmd, { yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(b.y - s.y - 1.35, Math.hypot(dx, dz)) }); run(0.1); tap(1, Btn.Use);
    assert.equal(state(1).holding, -b.id, `没抓到图案 ${symbol}`);
    put(1, 5.62, SLOTS[slot].z); Object.assign(ps[1].cmd, { yaw: -Math.PI / 2, pitch: -0.3 }); run(0.1); tap(1, Btn.Drop); run(0.4);
  };
  places.forEach(([x, z], i) => put(i, x, z)); run(0.2);
  return { room, ps, log, inner, puzzle, state, run, put, tiles, tap, place };
}

test('9 种图案各不超过 5 笔，都在画框内，镜像也不会和别的混淆', () => {
  assert.equal(SYMBOLS.length, 9);
  const grid = (symbol: number, mirror: boolean) => {
    const cells = new Set<number>();
    for (const s of SYMBOLS[symbol]) for (const [x, y] of trace(s, 30)) cells.add(Math.round((mirror ? 1 - x : x) * 20) * 100 + Math.round(y * 20));
    return cells;
  };
  for (let a = 0; a < 9; a++) {
    assert.ok(SYMBOLS[a].length <= 5);
    for (const s of SYMBOLS[a]) for (const [x, y] of trace(s)) assert.ok(x > 0 && x < 1 && y > 0 && y < 1, `图案 ${a} 画出了框`);
    for (let b = 0; b < 9; b++) for (const mirror of [false, true]) {
      if (a === b) continue;
      const p = grid(a, false), q = grid(b, mirror), same = [...p].filter((c) => q.has(c)).length;
      assert.ok(same / Math.min(p.size, q.size) < 0.6, `图案 ${a} 与 ${b} 太像`);
    }
  }
});

test('题目：5 个互不相同的图案，各种都会出现；A 房没人时不显示，再来就换', () => {
  const g = setup(), seen = new Set<number>(), all = new Set<string>();
  for (let i = 0; i < 40; i++) {
    g.put(0, -2, 22); g.run(0.05);
    const q = g.puzzle.question!;
    assert.equal(new Set(q).size, 5); for (const s of q) seen.add(s); all.add(q.join());
    g.run(0.05); assert.equal(g.puzzle.question, q, '有人在时题目不变');
    g.put(0, 0, 0); g.run(0.05); assert.equal(g.puzzle.question, null);
  }
  assert.equal(seen.size, 9); assert.ok(all.size > 30);
});

test('B 房和玻璃都看不到屏幕正面；屏幕贴在玻璃上方的 A 房墙面', () => {
  for (const s of SCREENS) {
    assert.ok(s.x < -0.15 && s.y > GLASS.y + GLASS.h, '应在墙的 A 面、玻璃上方');
    // 屏幕朝 -X：眼睛在它的 +X 一侧就只能看到背面。B 房和玻璃本身都在 +X 一侧
    assert.ok(-GLASS.half > s.x);
  }
  for (let i = 1; i < 5; i++) assert.ok(SCREENS[i].z > SCREENS[i - 1].z && SLOTS[i].z > SLOTS[i - 1].z, '面对屏幕和槽时，都是从左到右');
});

test('完整流程：放错会报错，换对就完成；拿走牌不作废，两间都空了才重来', () => {
  const g = setup(), q = [...g.puzzle.question!], { puzzle } = g;
  g.place(q[1], 0); g.place(q[0], 1);
  for (const i of [2, 3, 4]) { assert.equal(puzzle.state, 'open'); g.place(q[i], i); }
  assert.deepEqual(puzzle.slots.map((id) => g.inner.props[id - 1].spawn.symbol), [q[1], q[0], q[2], q[3], q[4]]);
  assert.equal(puzzle.state, 'wrong', '顺序不对');
  g.place(q[1], 1); // 槽里已有牌：顶替它，旧的回到架子上
  assert.deepEqual(puzzle.slots.map((id) => id && g.inner.props[id - 1].spawn.symbol), [0, q[1], q[2], q[3], q[4]]);
  assert.ok(Math.hypot(g.tiles[q[0]].x - TILES[q[0]].x, g.tiles[q[0]].z - TILES[q[0]].z) < 0.05);
  g.place(q[0], 0);
  assert.equal(puzzle.state, 'solved');
  assert.deepEqual(puzzle.question, q);
  const last = g.log.findLast((m) => m.t === 'puzzle')!;
  assert.deepEqual([last.state, last.filled], ['solved', [true, true, true, true, true]]);

  const b = g.tiles[q[4]]; g.put(1, 5.6, SLOTS[4].z); g.run(0.1); g.tap(1, Btn.Use); assert.equal(g.state(1).holding, -b.id);
  assert.equal(puzzle.state, 'solved'); g.tap(1, Btn.Drop);
  g.put(0, 0, 0); g.run(0.1); assert.equal(puzzle.state, 'solved', '还有人在 B 房');
  g.put(1, 1, 0); g.run(0.5); assert.equal(puzzle.state, 'open'); assert.deepEqual(puzzle.slots, [0, 0, 0, 0, 0]);
  for (const [i, t] of g.tiles.entries()) assert.ok(Math.hypot(t.x - TILES[i].x, t.z - TILES[i].z) < 0.05, `牌 ${i} 没回架子`);
});

test('一个人先看题再去 B 房行不通', () => {
  const g = setup([[-2, 22], [0, 0]]), q = [...g.puzzle.question!];
  g.put(0, 3, 22); g.run(0.1); assert.equal(g.puzzle.question, null);
  q.forEach((s, i) => { Object.assign(g.tiles[s], { ...SLOTS[i], holder: 0 }); }); g.run(0.2);
  assert.ok(!g.puzzle.slots.includes(0)); assert.equal(g.puzzle.state, 'open');
});

test('槽里的牌撞不掉；扔过去也能吸住；掉在地上的捡得起来', () => {
  const g = setup();
  g.place(0, 2); const b = g.tiles[0];
  g.put(1, 4.5, SLOTS[2].z); Object.assign(g.ps[1].cmd, { mz: 1, buttons: Btn.Run }); g.run(1.5);
  assert.deepEqual([b.x, b.z], [SLOTS[2].x, SLOTS[2].z]);
  Object.assign(g.ps[1].cmd, { mz: 0, buttons: 0 }); g.put(1, 3, 21);
  Object.assign(g.tiles[1], { x: 5.4, y: GROUND + 1.5, z: SLOTS[0].z, vx: 3, vy: 0.5, vz: 0, asleep: false }); g.run(1);
  assert.equal(g.puzzle.slots[0], g.tiles[1].id);
  Object.assign(g.tiles[2], { x: 3, y: GROUND + 1, z: 22, asleep: false }); g.run(1);
  g.put(1, 3, 21); Object.assign(g.ps[1].cmd, { yaw: Math.PI, pitch: -0.85 }); g.run(0.1); g.tap(1, Btn.Use);
  assert.equal(g.state(1).holding, -g.tiles[2].id);
});

test('房间扩大后没有压到别的东西，道具都在屋里且不会自己滑落', () => {
  const g = setup(); g.run(2);
  for (const b of g.inner.props.filter((p) => ['kettle', 'cloth', 'ice', 'tile'].includes(p.spawn.kind))) {
    assert.ok(inside(b) && Math.hypot(b.x - b.spawn.x, b.y - b.spawn.y!, b.z - b.spawn.z) < 0.05, `${b.spawn.kind} ${b.id}`);
  }
  for (const s of solids) if (s.tree || s.rock) assert.ok(Math.abs(s.x) - s.hx > 7 || s.z + s.hx < DOOR.z - 1 || s.z - s.hx > 26, `${s.x} ${s.z}`);
  for (let x = -7; x <= 7; x += 0.5) for (let z = 18; z <= 26; z += 0.5) assert.ok(Math.abs(terrainHeight(x, z) - GROUND) < 0.05, `地面不平 ${x} ${z}`);
});

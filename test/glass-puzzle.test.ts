import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { WebSocket } from 'ws';
import type { FogGlassRun } from '../server/levels/fog-glass.ts';
import type { LiveProp } from '../server/props.ts';
import { Room } from '../server/room.ts';
import { BUTTON, DOOR, DOOR_BUTTONS, GLASS, inside, SCREENS, SLOTS, TILES } from '../shared/levels/fog-glass/layout.ts';
import { aimAt, DRAW_SECONDS, FACE_SECONDS, FACES, STOP_SECONDS, WRONG_SECONDS } from '../shared/levels/fog-glass/puzzle.ts';
import { SYMBOLS, trace } from '../shared/levels/fog-glass/symbols.ts';
import { SLIDE_SECONDS } from '../shared/levels/level.ts';
import type { ServerMsg } from '../shared/protocol.ts';
import { Btn, type Command, eyeHeight, type PlayerState } from '../shared/player/sim.ts';
import { solids } from '../shared/world/map.ts';
import { GROUND, terrainHeight } from '../shared/world/terrain.ts';

/** 默认 0 号在 A 房，1 号在 B 房，由 1 号按门按钮关门，开始解谜 */
function setup(places: [number, number][] = [[-2, 22], [3, 22]], shut = true) {
  const room = new Room('TEST'), log: ServerMsg[] = [];
  const ps = places.map((_, i) => {
    const ws = { OPEN: 1, readyState: 1, close() {}, send: (d: string) => { if (!i) log.push(JSON.parse(d)); } } as unknown as WebSocket;
    return { ws, id: room.join(ws, `P${i}`, i, null)!, seq: 0, cmd: { buttons: 0, mx: 0, mz: 0, yaw: -Math.PI / 2, pitch: -0.3 } as Omit<Command, 'seq'> };
  });
  const inner = room as unknown as { world: Map<number, PlayerState>; props: LiveProp[]; levels: [FogGlassRun] }, { puzzle } = inner.levels[0].quiz;
  const state = (i: number) => inner.world.get(ps[i].id)!;
  const run = (s: number) => { for (let t = 0; t < s * 60; t++) { for (const p of ps) room.receive(p.id, p.ws, { t: 'c', c: [[++p.seq, p.cmd.buttons, p.cmd.mx, p.cmd.mz, p.cmd.yaw, p.cmd.pitch]] }); room.tick(); } };
  const put = (i: number, x: number, z: number) => Object.assign(state(i), { x, y: inside({ x, y: GROUND + 1, z }) ? GROUND + 0.1 : terrainHeight(x, z), z, vx: 0, vz: 0 });
  const tiles = inner.props.filter((b) => b.spawn.kind === 'tile');
  const tap = (i: number, b: number) => { ps[i].cmd.buttons = b; run(0.05); ps[i].cmd.buttons = 0; run(0.1); };
  /** 1 号看向某一点 */
  const look = (p: { x: number; y: number; z: number }) => {
    const s = state(1), dx = p.x - s.x, dz = p.z - s.z;
    Object.assign(ps[1].cmd, { yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(p.y - s.y - eyeHeight(s.h), Math.hypot(dx, dz)) }); run(0.1);
  };
  /** 1 号像真人一样：走到架子前抓牌，走到槽前对准，按左键放入 */
  const place = (symbol: number, slot: number) => {
    const b = tiles[symbol];
    if (b.x > 5.7) put(1, 5.5, b.z); else put(1, b.x, b.z - 0.8);
    look(b); tap(1, Btn.Use);
    assert.equal(state(1).holding, -b.id, `没抓到图案 ${symbol}`);
    put(1, 5.62, SLOTS[slot].z); look(SLOTS[slot]); tap(1, Btn.Use);
  };
  const press = () => { put(1, 5.62, BUTTON.z); look(BUTTON); tap(1, Btn.Use); };
  /** 按 B 房的门按钮，然后等门滑到位 */
  const toggle = () => { put(1, DOOR_BUTTONS[1].x, 19.3); look(DOOR_BUTTONS[1]); tap(1, Btn.Use); run(SLIDE_SECONDS); };
  places.forEach(([x, z], i) => put(i, x, z)); run(1);
  /** 关门并等题目抽完 */
  const begin = () => { toggle(); run(DRAW_SECONDS + 0.1); };
  if (shut) { begin(); put(1, ...places[1]); run(0.05); }
  return { toggle, begin, room, ps, log, inner, puzzle, state, run, put, tiles, tap, look, place, press };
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

test('题目：关门才出题，开门就作废，再关换新的；5 个互不相同，各种都会出现', () => {
  const g = setup([[-2, 22], [3, 22]], false), seen = new Set<number>(), all = new Set<string>();
  assert.deepEqual([g.puzzle.state, g.puzzle.question], ['idle', null]);
  for (let i = 0; i < 30; i++) {
    g.toggle();
    const q = g.puzzle.question!;
    assert.equal(new Set(q).size, 5); for (const s of q) seen.add(s); all.add(q.join());
    g.toggle(); assert.deepEqual([g.puzzle.state, g.puzzle.question], ['idle', null]);
  }
  assert.equal(seen.size, 9); assert.ok(all.size > 22);
});

test('抽题：门关好后持续 5 秒，这期间不能提交，屏幕该停下时才发出题目；中途开门就中止', () => {
  const g = setup([[-2, 22], [3, 22]], false), sent = () => g.log.flatMap((m) => (m.t === 'puzzle' ? [m] : []));
  g.log.length = 0; g.toggle(); g.run(0.1);
  assert.equal(g.puzzle.state, 'drawing');
  g.press(); assert.equal(g.puzzle.state, 'drawing', '抽题时不能提交');
  g.run(DRAW_SECONDS - STOP_SECONDS - 1); assert.equal(g.puzzle.state, 'drawing');
  for (const m of sent()) assert.equal(m.question, null, '屏幕停下之前不能泄露题目');
  g.run(1); assert.equal(g.puzzle.state, 'drawing'); assert.deepEqual(sent().at(-1)!.question, g.puzzle.question, '要留出时间让屏幕停在题目上');
  g.run(STOP_SECONDS); assert.equal(g.puzzle.state, 'open'); assert.deepEqual(sent().at(-1)!.question, g.puzzle.question);
  g.toggle(); g.toggle(); g.run(1); assert.equal(g.puzzle.state, 'drawing');
  g.toggle(); g.run(DRAW_SECONDS + 1); assert.deepEqual([g.puzzle.state, g.puzzle.question], ['idle', null]);
});

test('B 房和玻璃都看不到屏幕正面；屏幕贴在玻璃上方的 A 房墙面', () => {
  for (const s of SCREENS) {
    assert.ok(s.x < -0.15 && s.y > GLASS.y + GLASS.h, '应在墙的 A 面、玻璃上方');
    // 屏幕朝 -X：眼睛在它的 +X 一侧就只能看到背面。B 房和玻璃本身都在 +X 一侧
    assert.ok(-GLASS.half > s.x);
  }
  for (let i = 1; i < 5; i++) assert.ok(SCREENS[i].z > SCREENS[i - 1].z && SLOTS[i].z > SLOTS[i - 1].z, '面对屏幕和槽时，都是从左到右');
});

const WAIT = FACES * FACE_SECONDS;

test('完整流程：提交后先弹 4 个表情再出结果；答错能改，答对保持到开门', () => {
  const g = setup(), q = [...g.puzzle.question!], { puzzle } = g;
  const symbols = () => puzzle.slots.map((id) => id && g.inner.props[id - 1].spawn.symbol);
  /** 图案面（本地 +Z）朝向的方向 */
  const facing = (yaw: number) => [Math.round(Math.sin(yaw)), Math.round(Math.cos(yaw))];
  for (const t of g.tiles) assert.deepEqual(facing(t.yaw), [0, -1], '架子上的牌应朝向屋里');
  for (const [i, s] of [q[1], q[0], q[2], q[3], q[4]].entries()) g.place(s, i);
  assert.deepEqual(symbols(), [q[1], q[0], q[2], q[3], q[4]]);
  for (const id of puzzle.slots) assert.deepEqual(facing(g.inner.props[id - 1].yaw), [-1, 0], '槽里的牌应朝向屋里');
  g.run(1); assert.equal(puzzle.state, 'open', '放满了也要按按钮才判定');

  g.log.length = 0; g.press();
  assert.equal(puzzle.state, 'judging');
  g.run(WAIT - 0.4); assert.equal(puzzle.state, 'judging', '不能立刻出结果');
  g.run(0.4); assert.equal(puzzle.state, 'wrong', '顺序不对');
  assert.deepEqual(g.log.flatMap((m) => (m.t === 'puzzle' ? [`${m.state}${m.face}`] : [])), ['judging0', 'judging1', 'judging2', 'judging3', 'wrong0']);

  // 交换：手里的进槽，槽里的到手上
  g.put(1, 5.62, SLOTS[0].z); g.look(SLOTS[0]); g.tap(1, Btn.Use); assert.equal(g.state(1).holding, -g.tiles[q[1]].id);
  g.put(1, 5.62, SLOTS[1].z); g.look(SLOTS[1]); g.tap(1, Btn.Use); assert.equal(g.state(1).holding, -g.tiles[q[0]].id);
  assert.equal(g.tiles[q[0]].holder, g.ps[1].id); assert.equal(puzzle.state, 'open', '开始改答案，不再显示上次的结果');
  g.put(1, 5.62, SLOTS[0].z); g.look(SLOTS[0]); g.tap(1, Btn.Use); assert.equal(g.state(1).holding, 0);
  assert.deepEqual(symbols(), q);

  g.press(); g.put(0, 0, 0); // 提交后 A 走了也不影响
  g.run(WAIT); assert.equal(puzzle.state, 'solved'); assert.deepEqual(puzzle.question, q);
  const b = g.tiles[q[4]]; g.put(1, 5.62, SLOTS[4].z); g.look(b); g.tap(1, Btn.Use); assert.equal(g.state(1).holding, -b.id);
  g.press(); assert.equal(puzzle.state, 'solved', '完成后拿走牌、再按按钮都不作废');
  g.tap(1, Btn.Drop); g.run(0.5);
  g.toggle(); assert.equal(puzzle.state, 'idle'); g.begin(); assert.equal(puzzle.state, 'open'); assert.deepEqual(puzzle.slots, [0, 0, 0, 0, 0]); g.run(0.5);
  for (const [i, t] of g.tiles.entries()) assert.ok(Math.hypot(t.x - t.spawn.x, t.z - t.spawn.z) < 0.05, `牌 ${i} 没回架子`);
});

test('架子上的牌：每间房、每局都打乱，一格一块，不影响别的房间', () => {
  const order = (g: ReturnType<typeof setup>) => g.tiles.map((t) => t.spawn.x), spots = TILES.map((t) => t.x), seen = new Set<string>();
  for (let i = 0; i < 12; i++) {
    const g = setup(); seen.add(order(g).join());
    assert.deepEqual(order(g).sort((a, b) => a - b), spots);
    for (const t of g.tiles) assert.ok(Math.abs(t.x - t.spawn.x) < 0.05);
  }
  assert.ok(seen.size > 8); assert.deepEqual(TILES.map((t) => t.x), spots);
  const g = setup(), before = order(g); g.toggle(); g.toggle();
  assert.notDeepEqual(order(g), before);
});

test('透镜在 B 房，拿得起来；拿着它左键不会放进槽', () => {
  const g = setup(), b = g.inner.props.find((p) => p.spawn.kind === 'lens')!;
  assert.ok(b.x > 0 && inside(b)); assert.equal(b.id, g.inner.props.length, '新物品加在末尾');
  g.put(1, b.x + 0.7, b.z + 0.5); g.look(b); g.tap(1, Btn.Use); assert.equal(g.state(1).holding, -b.id);
  g.put(1, 5.62, SLOTS[2].z); g.look(SLOTS[2]); g.tap(1, Btn.Use);
  assert.equal(g.state(1).holding, -b.id); assert.deepEqual(g.puzzle.slots, [0, 0, 0, 0, 0]);
});

test('没放满就提交算错，过一会儿恢复；判定以按下那一刻为准', () => {
  const g = setup(), q = [...g.puzzle.question!];
  g.press(); g.run(WAIT); assert.equal(g.puzzle.state, 'wrong');
  g.run(WRONG_SECONDS); assert.equal(g.puzzle.state, 'open');
  q.slice(0, 4).forEach((s, i) => g.place(s, i));
  g.press(); g.place(q[4], 4); g.run(WAIT); assert.equal(g.puzzle.state, 'wrong');
});

test('门开着时按提交没有反应；出结果途中开门也会中止', () => {
  const g = setup([[-2, 22], [3, 22]], false);
  g.press(); g.run(WAIT + 0.2); assert.equal(g.puzzle.state, 'idle');
  g.begin(); g.press(); assert.equal(g.puzzle.state, 'judging'); g.toggle(); g.run(WAIT); assert.equal(g.puzzle.state, 'idle');
});

test('只有左键对准才放得进去：右键放下、扔过去都不入槽；槽里的牌撞不掉', () => {
  const g = setup();
  g.place(0, 2); const b = g.tiles[0];
  g.put(1, 4.5, SLOTS[2].z); Object.assign(g.ps[1].cmd, { yaw: -Math.PI / 2, mz: 1, buttons: Btn.Run }); g.run(1.5);
  assert.deepEqual([b.x, b.z], [SLOTS[2].x, SLOTS[2].z]);
  Object.assign(g.ps[1].cmd, { mz: 0, buttons: 0 });
  g.put(1, 5.62, SLOTS[2].z); g.look(b); g.tap(1, Btn.Use); assert.equal(g.state(1).holding, -b.id); assert.equal(g.puzzle.slots[2], 0);
  g.tap(1, Btn.Drop); g.run(1); assert.equal(g.state(1).holding, 0); assert.deepEqual(g.puzzle.slots, [0, 0, 0, 0, 0]);
  g.put(1, 3, 21); Object.assign(g.tiles[1], { x: 5.4, y: GROUND + 1.5, z: SLOTS[0].z, vx: 3, vy: 0.5, vz: 0, asleep: false }); g.run(1);
  assert.deepEqual(g.puzzle.slots, [0, 0, 0, 0, 0]);
});

test('准星：槽只在拿着牌时亮，按钮在判定时不亮，隔着玻璃或太远都不亮', () => {
  const me = { x: 5.62, y: GROUND + 0.1, z: 0, h: 1.5 };
  const aim = (p: { x: number; y: number; z: number }, tile: boolean, state: 'idle' | 'drawing' | 'open' | 'judging' | 'wrong' | 'solved' = 'open', x = me.x) => {
    const at = { ...me, x, z: p.z };
    return aimAt(at, -Math.PI / 2, Math.atan2(p.y - at.y - eyeHeight(at.h), p.x - x), tile, state);
  };
  SLOTS.forEach((s, i) => { assert.deepEqual(aim(s, true), { on: 'slot', slot: i }); assert.equal(aim(s, false), null); });
  for (const tile of [true, false]) {
    assert.deepEqual(aim(BUTTON, tile), { on: 'button' }); assert.deepEqual(aim(BUTTON, tile, 'wrong'), { on: 'button' });
    for (const state of ['idle', 'drawing', 'judging', 'solved'] as const) assert.notEqual(aim(BUTTON, tile, state)?.on, 'button');
  }
  assert.equal(aim(BUTTON, false, 'open', 3), null); assert.equal(aim(SLOTS[2], true, 'open', -1), null);
});

test('房间扩大后没有压到别的东西，道具都在屋里且不会自己滑落', () => {
  const g = setup(); g.run(2);
  for (const b of g.inner.props.filter((p) => ['kettle', 'cloth', 'ice', 'tile', 'lens'].includes(p.spawn.kind))) {
    assert.ok(inside(b) && Math.hypot(b.x - b.spawn.x, b.y - b.spawn.y!, b.z - b.spawn.z) < 0.05, `${b.spawn.kind} ${b.id}`);
  }
  for (const s of solids) if (s.tree || s.rock) assert.ok(Math.abs(s.x) - s.hx > 7 || s.z + s.hx < DOOR.z - 1 || s.z - s.hx > 26, `${s.x} ${s.z}`);
  for (let x = -7; x <= 7; x += 0.5) for (let z = 18; z <= 26; z += 0.5) assert.ok(Math.abs(terrainHeight(x, z) - GROUND) < 0.05, `地面不平 ${x} ${z}`);
});

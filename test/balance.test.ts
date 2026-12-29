import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { WebSocket } from 'ws';
import type { BalanceRun } from '../server/levels/balance.ts';
import { Room } from '../server/room.ts';
import { defaultConfig, setParam, TILT_LIMIT } from '../shared/levels/balance/config.ts';
import { BALL_R, board, BOTTOM, BUTTON, cell, CELL, DECK, type Maze, MAZES, RAIL, SITE, sizeFor, TOP } from '../shared/levels/balance/layout.ts';
import { aimAt, BalancePuzzle } from '../shared/levels/balance/puzzle.ts';
import type { Party } from '../shared/levels/level.ts';
import { levelWidth } from '../shared/levels/sites.ts';
import { DEV_TOOLS } from '../shared/flags.ts';
import { Btn, type Command, eyeHeight, type PlayerState } from '../shared/player/sim.ts';
import type { ServerMsg } from '../shared/protocol.ts';
import { boards, type DoorState } from '../shared/world/map.ts';
import { probe } from '../shared/world/solid.ts';
import { GROUND } from '../shared/world/terrain.ts';

type Spot = [col: number, row: number];
const NO = boards.indexOf(board), SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]], MIDDLE = (DECK[0] + DECK[1]) / 2;
// 不另外说明的都用最小的规格
const { hx: HX, hz: HZ, center: CENTER, edge: EDGE, start: START } = MAZES[0];
const open = (m: Maze, [c, r]: Spot, dc: number, dr: number) => m.art[r * 2 + 1 + dr]?.[c * 2 + 1 + dc] !== '#';
const spot = (m: Maze, p: { x: number; z: number }): Spot => [Math.round(p.x / CELL + m.cols / 2 - 0.5), Math.round(p.z / CELL + m.rows / 2 - 0.5)];
/** 从起点到每一格的路 */
function routes(m: Maze) {
  const start = spot(m, m.start), found = new Map([[String(start), [start]]]), queue = [start];
  while (queue.length) {
    const [c, r] = queue.shift()!;
    for (const [dc, dr] of SIDES) {
      const next: Spot = [c + dc, r + dr];
      if (!open(m, [c, r], dc, dr) || found.has(String(next))) continue;
      found.set(String(next), [...found.get(String([c, r]))!, next]); queue.push(next);
    }
  }
  return found;
}

const atStart = (p: BalancePuzzle) => !p.solved && Math.hypot(p.ball.x - p.maze.start.x, p.ball.z - p.maze.start.z) < 0.05;

function setup(count = 2, party: Party = 2) {
  const room = new Room('TEST', party);
  const ps = Array.from({ length: count }, (_, i) => {
    const log: ServerMsg[] = [], ws = { OPEN: 1, readyState: 1, close() {}, send: (d: string) => { log.push(JSON.parse(d)); } } as unknown as WebSocket;
    return { ws, log, id: room.join(ws, `P${i}`, null)!, seq: 0, cmd: { buttons: 0, mx: 0, mz: 0, yaw: 0, pitch: 0 } as Omit<Command, 'seq'> };
  });
  const inner = room as unknown as { world: Map<number, PlayerState>; doors: DoorState; levels: [unknown, unknown, BalanceRun] }, { puzzle } = inner.levels[2];
  const state = (i: number) => inner.world.get(ps[i].id)!;
  const tick = () => { for (const p of ps) room.receive(p.id, p.ws, { t: 'c', c: [[++p.seq, p.cmd.buttons, p.cmd.mx, p.cmd.mz, p.cmd.yaw, p.cmd.pitch]] }); room.tick(); };
  const run = (s: number) => { for (let t = 0; t < s * 60; t++) tick(); };
  const put = (i: number, x: number, z: number, y: number) => { Object.assign(state(i), { x, y, z, vx: 0, vy: 0, vz: 0, airTop: y, ride: 0, daze: 0 }); Object.assign(ps[i].cmd, { mx: 0, mz: 0, buttons: 0 }); };
  /** 站到迷宫上，坐标相对中心 */
  const on = (i: number, x: number, z: number) => { const at = { x: board.x + x, z: board.z + z }; put(i, at.x, at.z, probe(board, at.x, at.z).top); };
  const go = (i: number, x: number, z: number, jump = false, seconds = 30) => {
    const s = state(i), { cmd } = ps[i];
    for (let t = 0; t < seconds * 60 && Math.hypot(x - s.x, z - s.z) > 0.2; t++) { cmd.yaw = Math.atan2(s.x - x, s.z - z); cmd.mz = 1; cmd.buttons = jump && t % 30 < 5 ? Btn.Jump : 0; tick(); }
    cmd.mz = 0; cmd.buttons = 0; run(0.4);
    return Math.hypot(x - s.x, z - s.z) < 0.6;
  };
  const foot = (i: number) => { const s = state(i); return s.y - probe(board, s.x, s.z).top; };
  /** 站到平台上 */
  const wait = (i: number) => put(i, SITE.x + 1 + i * 0.6, MIDDLE, TOP);
  return { room, ps, inner, puzzle, state, run, tick, put, on, go, foot, wait };
}

test('平面图：三种规格一个比一个大，路宽相同；每一格都走得到，洞在死胡同里', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 12].map(sizeFor), [0, 0, 0, 1, 2, 2, 2]);
  for (const [i, m] of MAZES.entries()) {
    assert.ok(m.art.every((l) => l.length === m.cols * 2 + 1));
    if (i) assert.ok(m.hx > MAZES[i - 1].hx + 1 && m.hz > MAZES[i - 1].hz + 1);
    assert.equal(routes(m).size, m.cols * m.rows);
    assert.equal(SIDES.filter(([a, b]) => open(m, spot(m, m.hole), a, b)).length, 1);
    for (const { x, z } of [m.start, m.hole]) assert.ok(m.bars.every((b) => Math.hypot(Math.max(0, Math.abs(x - b.x) - b.hx), Math.max(0, Math.abs(z - b.z) - b.hz)) > BALL_R));
    assert.ok(m.hx * 2 < levelWidth('balance') && BOTTOM - Math.tan(TILT_LIMIT * Math.PI / 180) * Math.hypot(m.hx, m.hz) > GROUND + 0.3, '四角会碰到地');
  }
});

test('从正门走上台阶，跨过缝就站到迷宫上；人会跟着迷宫升降', () => {
  const g = setup(1);
  g.put(0, SITE.x, SITE.z - 6, GROUND);
  assert.ok(g.go(0, CENTER.x, CENTER.z), `停在 ${g.state(0).x - SITE.x} ${g.state(0).z}`);
  assert.ok(Math.abs(g.state(0).y - TOP) < 0.05);
  g.go(0, CENTER.x + EDGE.x, CENTER.z);
  for (let t = 0; t < 180; t++) { g.tick(); assert.ok(Math.abs(g.foot(0)) < 0.03, `脚离玻璃 ${g.foot(0)}`); }
  assert.ok(g.state(0).y < TOP - 0.15, '边缘没有往下沉');
});

test('重量：站中间不动，越靠边越斜，人越多越斜，不超过上限；叠着的人也算', () => {
  const g = setup(4), deg = () => ({ ...g.puzzle.tilt }), { tiltPerPerson, maxTilt } = defaultConfig();
  g.on(0, 0, 0); g.run(3); assert.ok(Math.hypot(deg().x, deg().z) < 0.05);
  g.on(0, EDGE.x / 2, 0); g.run(4); assert.ok(Math.abs(deg().x - tiltPerPerson / 2) < 0.1, `${deg().x}`);
  g.on(0, EDGE.x, 0); g.run(4); assert.ok(Math.abs(deg().x - tiltPerPerson) < 0.1); assert.ok(Math.abs(deg().z) < 0.05);
  g.on(1, -EDGE.x, 0); g.run(5); assert.ok(Math.abs(deg().x) < 0.1, '两边各一人应当平衡');
  g.on(1, EDGE.x, 0.8); g.run(4); assert.ok(Math.abs(deg().x - Math.min(maxTilt, tiltPerPerson * 2)) < 0.1);
  g.on(1, 0, 0); g.run(4);
  const s = g.state(0); g.put(1, s.x, s.z, s.y + s.h + 0.02); g.run(4);
  assert.equal(g.state(1).ride, s.id); assert.ok(Math.abs(deg().x - Math.min(maxTilt, tiltPerPerson * 2)) < 0.1, '踩在头上的人没算');
  for (let i = 0; i < 4; i++) g.on(i, EDGE.x, EDGE.z - i * 0.7);
  g.run(5); assert.ok(Math.abs(Math.hypot(deg().x, deg().z) - maxTilt) < 0.05);
});

test('踩在护栏上也算重量，和站在边缘一样', () => {
  const { tiltPerPerson } = defaultConfig();
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1]]) {
    const g = setup(1), s = g.state(0), x = CENTER.x + dx * (HX - RAIL.half), z = CENTER.z + dz * (HZ - RAIL.half);
    g.put(0, x, z, TOP + RAIL.height + 0.05); g.run(4);
    assert.ok(g.foot(0) > RAIL.height - 0.1 && s.grounded, `没站在护栏上：${g.foot(0)}`);
    const { x: tx, z: tz } = g.puzzle.tilt;
    assert.ok(Math.abs(tx - dx * tiltPerPerson) < 0.1 && Math.abs(tz - dz * tiltPerPerson) < 0.1, `${tx} ${tz}`);
  }
});

test('迷宫上没有人时恢复水平', () => {
  const g = setup(2);
  g.on(0, EDGE.x, 0); g.on(1, EDGE.x, 1); g.run(3); assert.ok(g.puzzle.tilt.x > 4, `${g.puzzle.tilt.x}`);
  g.put(0, SITE.x, SITE.z - 6, GROUND); g.put(1, SITE.x + 1, SITE.z - 6, GROUND); g.run(6);
  assert.deepEqual(g.puzzle.tilt, { x: 0, z: 0 }); assert.equal(Math.abs(g.inner.doors.tilts[NO].gx), 0);
  const s = g.ps[0].log.findLast((m) => m.t === 's')!;
  assert.ok(s.tilt.every((v) => Math.abs(v) === 0)); assert.equal(board.y1, TOP);
});

test('一个人站到边上，小球就往那边滚；站在中间不滚', () => {
  const g = setup(1), { puzzle } = g, [dx, dz] = SIDES.find(([a, b]) => open(puzzle.maze, spot(puzzle.maze, START), a, b))!;
  g.on(0, 0, 0); g.run(3); assert.ok(Math.hypot(puzzle.ball.x - START.x, puzzle.ball.z - START.z) < 0.01);
  g.on(0, dx * EDGE.x, dz * EDGE.z); g.run(4);
  assert.ok((puzzle.ball.x - START.x) * dx + (puzzle.ball.z - START.z) * dz > 1, JSON.stringify(puzzle.ball));
});

for (const [size, m] of MAZES.entries()) test(`${size + 2} 人规格：只靠一个人在上面跑动，也能把小球一路滚进洞里`, () => {
  const g = setup(1, size + 2 as Party), { puzzle } = g, me = g.state(0), { cmd } = g.ps[0], path = routes(m).get(String(spot(m, m.hole)))!;
  g.wait(0); g.run(0.2); assert.equal(puzzle.size, size); assert.equal(board.hx, m.hx);
  g.on(0, 0, 0);
  const clamp = (v: number, max: number) => Math.max(-max, Math.min(max, v));
  const GAIN = 12, LOOK = 2; // 跑位的幅度；提前多少秒刹车
  let step = 1;
  for (let t = 0; t < 60 * 1200 && !puzzle.solved; t++) {
    const b = puzzle.ball, to = cell(m, ...path[step]);
    if (step < path.length - 1 && Math.hypot(b.x - to.x, b.z - to.z) < 0.35) step++;
    // 往要去的那一边跑，球太快就往回跑；只靠自己的脚，不瞬移
    const x = m.center.x + clamp((to.x - b.x - b.vx * LOOK) * GAIN, m.edge.x) - me.x, z = m.center.z + clamp((to.z - b.z - b.vz * LOOK) * GAIN, m.edge.z) - me.z;
    Object.assign(cmd, { yaw: Math.atan2(-x, -z), mz: Math.hypot(x, z) > 0.15 ? 1 : 0, buttons: Btn.Run });
    g.tick();
  }
  assert.ok(puzzle.solved, `停在第 ${step} 步 ${JSON.stringify(puzzle.ball)}`);
  Object.assign(cmd, { mz: 0, buttons: 0 });
  g.run(0.2); assert.ok(g.ps[0].log.some((l) => l.t === 'balance' && l.solved && l.size === size));
});

test('按按钮，小球回到起点；对不准、背对时按不了', () => {
  const g = setup(1), { puzzle } = g;
  Object.assign(puzzle, { solved: true, ball: { ...MAZES[0].hole, vx: 0, vz: 0 } });
  const s = g.state(0);
  g.put(0, BUTTON.x + 0.7, BUTTON.z, TOP); g.run(0.1);
  Object.assign(g.ps[0].cmd, { yaw: Math.PI / 2, pitch: Math.atan2(BUTTON.y - s.y - eyeHeight(s.h), 0.7) }); g.run(0.1);
  assert.ok(aimAt(s, g.ps[0].cmd.yaw, g.ps[0].cmd.pitch)); assert.ok(!aimAt(s, -Math.PI / 2, 0));
  g.ps[0].cmd.buttons = Btn.Use; g.run(0.1);
  assert.ok(atStart(puzzle)); assert.ok(g.ps[0].log.some((m) => m.t === 'balance-press'));
});

test('规格由开服时选的人数定：来多少人都不变，新来的人一进来就知道；没人时小球回到起点', () => {
  for (const [party, size] of [[2, 0], [3, 1], [4, 2]] as const) {
    const g = setup(5, party); assert.equal(g.puzzle.size, size);
    assert.ok(g.ps[4].log.some((m) => m.t === 'balance' && m.size === size));
    g.wait(0); g.run(0.1); assert.equal(board.hx, MAZES[size].hx);
    for (const i of g.ps.keys()) g.wait(i);
    g.run(0.1); assert.equal(g.puzzle.size, size);
    const s = g.ps[0].log.findLast((m) => m.t === 's')!; assert.equal(s.tilt[NO * 3 + 2], size);
    g.puzzle.ball.x += 3;
    for (const i of g.ps.keys()) g.put(i, i, 0, GROUND);
    g.run(0.1); assert.ok(atStart(g.puzzle));
  }
});

test('小球怎么甩都留在迷宫里，不会穿墙', () => {
  const p = new BalancePuzzle();
  Object.assign(p.config, { rollAccel: 10, maxRoll: 8, catchSpeed: 0, rollDrag: 0, bounce: 0.9, tiltSpeed: 10, tiltEase: 10 });
  const m = p.maze;
  let cellNow = spot(m, p.ball);
  for (let t = 0; t < 60 * 120; t++) {
    const a = Math.floor(t / 45) * 2.4;
    p.step({ x: Math.cos(a) * 3, z: Math.sin(a) * 3 });
    assert.ok(Math.abs(p.ball.x) < HX - 0.25 && Math.abs(p.ball.z) < HZ - 0.25);
    const next = spot(m, p.ball), dc = next[0] - cellNow[0], dr = next[1] - cellNow[1];
    assert.ok(Math.abs(dc) + Math.abs(dr) <= 1 && open(m, cellNow, dc, dr), `从 ${cellNow} 穿到 ${next}`);
    cellNow = next;
  }
});

test('护栏：倒着、侧着、跑着都走不出去，倾斜时也一样；北边的口子通到平台', () => {
  for (const tilted of [false, true]) for (let yaw = 0; yaw < 8; yaw++) for (const [mx, mz] of [[0, -1], [1, 0], [0, 1]]) {
    const g = setup(3), s = g.state(0);
    if (tilted) for (const i of [1, 2]) g.on(i, EDGE.x, EDGE.z - i);
    g.on(0, 6, 0); g.run(tilted ? 2 : 0.1);
    Object.assign(g.ps[0].cmd, { yaw: yaw * Math.PI / 4, mx, mz, buttons: Btn.Run });
    for (let t = 0; t < 60 * 8; t++) {
      g.tick();
      const z = s.z - CENTER.z;
      if (z < -HZ) { assert.ok(Math.abs(s.x - CENTER.x) < 2.3 && s.y > TOP - 1, '从口子以外的地方掉下去了'); break; }
      assert.ok(Math.abs(s.x - CENTER.x) < HX && z < HZ && s.y > TOP - 2 && Math.abs(g.foot(0)) < 0.1, `朝 ${yaw} ${mx} ${mz} 走出去了：${s.x - CENTER.x} ${z}`);
    }
  }
});

test('走不到迷宫底下，从哪边掉下去都能走回来', () => {
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1]]) {
    const g = setup(3), s = g.state(0);
    if (DEV_TOOLS) for (const [key, value] of [['tiltPerPerson', TILT_LIMIT], ['maxTilt', TILT_LIMIT]] as const) setParam(g.puzzle.config, key, value);
    for (const i of [1, 2]) g.on(i, -dx * (EDGE.x) + (dz ? i - 1.5 : 0), -dz * (EDGE.z) + (dx ? i - 1.5 : 0)); // 对面压下去，这边翘到最高
    g.put(0, CENTER.x + dx * (HX + 2), CENTER.z + dz * (HZ + 2), GROUND); g.run(4);
    g.go(0, CENTER.x, CENTER.z, true, 4);
    assert.ok(Math.abs(s.x - CENTER.x) > HX || Math.abs(s.z - CENTER.z) > HZ, `从 ${dx} ${dz} 钻进去了`);
    g.on(0, dx * EDGE.x + dz * 2, dz * EDGE.z + dx * 2); g.run(0.2); // 避开正中的灯杆
    g.go(0, CENTER.x + dx * (HX + 3) + dz * 2, CENTER.z + dz * (HZ + 3) + dx * 2, true); g.run(3); // 跳过护栏
    assert.ok(Math.abs(s.y - GROUND) < 0.05, `掉下去后停在 ${s.y}`);
    const side = dx || 1, out = SITE.x + side * (HX + 3);
    assert.ok(g.go(0, out, s.z) && g.go(0, out, SITE.z - 2) && g.go(0, SITE.x, SITE.z - 2) && g.go(0, SITE.x, MIDDLE), '绕不回平台');
    assert.ok(Math.abs(s.y - TOP) < 0.05);
  }
});

test('参数：越界会被夹住，不认识的不收；各个游戏房间的倾斜互不影响', () => {
  const c = defaultConfig();
  assert.ok(setParam(c, 'maxTilt', 99)); assert.equal(c.maxTilt, TILT_LIMIT);
  assert.ok(!setParam(c, 'toString', 1)); assert.ok(!setParam(c, 'maxTilt', NaN)); assert.ok(!setParam(c, 'maxTilt', '3'));
  const a = setup(1), b = setup(1);
  a.on(0, EDGE.x, 0); a.run(3); b.run(0.1); assert.equal(board.tilt!.gx + 0, 0);
  a.run(0.1); assert.ok(board.tilt!.gx < -0.03);
  const c4 = setup(1, 4); c4.run(0.1); assert.equal(board.hx, MAZES[2].hx); a.run(0.05); assert.equal(board.hx, HX);
});

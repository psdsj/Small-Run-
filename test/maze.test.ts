import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { WebSocket } from 'ws';
import type { MazeRun } from '../server/levels/maze.ts';
import type { LiveProp } from '../server/props.ts';
import { Room } from '../server/room.ts';
import { FACE_SECONDS, FACES } from '../shared/levels/fog-glass/puzzle.ts';
import { ART, BEAM, BEAM_H, cell, COLS, CONTROL, DOOR, DOOR_BUTTON, ENTRANCE, FLOOR, GLYPH_BUTTONS, HALL_STEPS, HATCH_STATIONS, HATCHES, LANE, LOBBY, MAZE, puzzleRoom, RIVETS, ROWS, SITE, SLOTS, STATIONS, SUBMIT, TURNSTILE } from '../shared/levels/maze/layout.ts';
import { CODES, codeSeconds } from '../shared/levels/maze/morse.ts';
import type { MazeClientMsg } from '../shared/levels/maze/messages.ts';
import { DEV_TOOLS } from '../shared/flags.ts';
import { inZone, SLIDE_SECONDS, type Zone } from '../shared/levels/level.ts';
import { pickRivet } from '../shared/player/rivet.ts';
import { Btn, type Command, eyeHeight, type PlayerState, RADIUS } from '../shared/player/sim.ts';
import type { ServerMsg } from '../shared/protocol.ts';
import { type DoorState, hatches, inDark, puzzleRooms, radioRoomAt, roomAt, solidsNear } from '../shared/world/map.ts';
import { probe } from '../shared/world/solid.ts';
import { hears } from '../shared/world/props.ts';
import { GROUND, terrainHeight } from '../shared/world/terrain.ts';

const { x: X, z: Z } = SITE;
type At = { x: number; y: number; z: number };
const { Run, Jump, Use, Crouch } = Btn, DOOR_NO = puzzleRooms.indexOf(puzzleRoom);

type Spot = [col: number, row: number];
const here = (s: { x: number; z: number }): Spot => {
  const near = (n: number, d: (i: number) => number) => Array.from({ length: n }, (_, i) => i).reduce((a, b) => (d(b) < d(a) ? b : a));
  return [near(COLS, (i) => Math.abs(cell(i, 0).x - s.x)), near(ROWS, (i) => Math.abs(cell(0, i).z - s.z))];
};
/** 平面图上地面走得通的相邻格子。跑酷巷里不能一路走过去，只算进出它的岔路 */
const LANES = (c: number, r: number) => (r === 0 && c >= 8 && c <= 14) || r === ROWS - 1;
const nextTo = ([c, r]: Spot, hatch = false): Spot[] => ([[1, 0], [-1, 0], [0, 1], [0, -1]] as Spot[])
  .filter(([dc, dr]) => { const v = ART[r * 2 + dr]?.[c * 2 + dc]; return (v === '.' || (hatch && v === '+')) && !(LANES(c, r) && LANES(c + dc, r + dr)); })
  .map(([dc, dr]) => [c + dc, r + dr]);
function route(from: Spot, to: Spot, hatch = false) {
  const paths = [[from]], seen = new Set([String(from)]);
  while (paths.length) {
    const path = paths.shift()!, at = path.at(-1)!;
    if (String(at) === String(to)) return path;
    for (const n of nextTo(at, hatch)) if (!seen.has(String(n))) { seen.add(String(n)); paths.push([...path, n]); }
  }
  throw new Error(`${from} 走不到 ${to}`);
}

/** 0 号在总控室，1 号在迷宫入口，2 号在外面的广场 */
function setup(shut = true) {
  const room = new Room('TEST');
  const ps = [0, 1, 2].map((i) => {
    const log: ServerMsg[] = [], ws = { OPEN: 1, readyState: 1, close() {}, send: (d: string) => { const m = JSON.parse(d) as ServerMsg; if (m.t !== 's') log.push(m); } } as unknown as WebSocket;
    return { ws, log, id: room.join(ws, `P${i}`, null)!, seq: 0, cmd: { buttons: 0, mx: 0, mz: 0, yaw: 0, pitch: 0 } as Omit<Command, 'seq'> };
  });
  const inner = room as unknown as { world: Map<number, PlayerState>; props: LiveProp[]; doors: DoorState; levels: [unknown, MazeRun] }, { puzzle } = inner.levels[1];
  const state = (i: number) => inner.world.get(ps[i].id)!;
  const tick = () => { for (const p of ps) room.receive(p.id, p.ws, { t: 'c', c: [[++p.seq, p.cmd.buttons, p.cmd.mx, p.cmd.mz, p.cmd.yaw, p.cmd.pitch]] }); room.tick(); };
  const run = (s: number) => { for (let t = 0; t < s * 60; t++) tick(); };
  const put = (i: number, x: number, z: number, y = FLOOR) => { Object.assign(state(i), { x, y, z, vx: 0, vy: 0, vz: 0, airTop: y, hang: 0 }); Object.assign(ps[i].cmd, { mx: 0, mz: 0, buttons: 0 }); };
  const look = (i: number, p: At) => {
    const s = state(i), dx = p.x - s.x, dz = p.z - s.z;
    Object.assign(ps[i].cmd, { yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(p.y - s.y - eyeHeight(s.h), Math.hypot(dx, dz)) });
  };
  const tap = (i: number, b: number) => { ps[i].cmd.buttons = b; run(0.05); ps[i].cmd.buttons = 0; run(0.1); };
  /** 像真人一样朝一处走去；jump：什么时候起跳 */
  const go = (i: number, x: number, z: number, jump: (s: PlayerState) => boolean = () => false, seconds = 6) => {
    const s = state(i), { cmd } = ps[i];
    for (let t = 0; t < seconds * 60 && Math.hypot(x - s.x, z - s.z) > 0.25; t++) {
      cmd.yaw = Math.atan2(-(x - s.x), -(z - s.z)); cmd.mz = 1; cmd.buttons = Run | (jump(s) ? Jump : 0); tick();
    }
    cmd.mz = 0; cmd.buttons = 0; run(0.3);
    return Math.hypot(x - s.x, z - s.z) < 0.6;
  };
  /** 沿着平面图走到某一格，不走升降门 */
  const walk = (i: number, ...to: Spot) => { for (const [c, r] of route(here(state(i)), to).slice(1)) { const p = cell(c, r); if (!go(i, p.x, p.z)) return false; } return true; };
  const press = (i: number, f: At & { nx: number; nz: number }) => { const y = f.y - 1.3; put(i, f.x + f.nx * 0.6, f.z + f.nz * 0.6, y); run(0.05); look(i, f); tap(i, Use); };
  const door = () => { put(0, DOOR_BUTTON.x, DOOR_BUTTON.z + 0.8); look(0, DOOR_BUTTON); tap(0, Use); run(SLIDE_SECONDS); };
  const give = (i: number, kind: string, net?: string, nth = 0) => { const b = inner.props.filter((q) => q.spawn.kind === kind && q.spawn.net === net)[nth]; b.holder = ps[i].id; state(i).holding = -b.id; return b; };
  put(0, X + 6, Z + 4.5); put(1, TURNSTILE.x, Z + 8.2); put(2, X, Z - 21, GROUND); run(0.3);
  if (shut) { door(); assert.ok(inner.doors.isShut(DOOR_NO), '门没关上'); }
  return { room, ps, inner, puzzle, state, run, tick, put, look, tap, go, walk, press, door, give, isOpen: (i: number) => inner.doors.isOpen(hatches.indexOf(HATCHES[i])) };
}

test('码：长度相同，任意两种至少差两位，没有全点全划', () => {
  assert.equal(CODES.length, 9);
  CODES.forEach((a, i) => {
    assert.equal(a.length, 5); assert.ok(a.some((v) => v) && a.some((v) => !v));
    CODES.slice(i + 1).forEach((b) => assert.ok(a.filter((v, k) => v !== b[k]).length >= 2, `${a} 与 ${b}`));
  });
});

test('只有一个总入口：进门厅后，左手进总控室，正前方是转门；关门后进不了总控室', () => {
  const g = setup(false), s = g.state(2), at = (z: Zone) => inZone(z, s.x, s.y + 0.1, s.z);
  g.put(2, ENTRANCE.x, Z - 2, GROUND); assert.ok(g.go(2, ENTRANCE.x, Z + 1.5) && at(LOBBY), '进不了门厅');
  assert.ok(g.go(2, X + 1.5, DOOR.z) && at(CONTROL), '进不了总控室'); assert.ok(g.go(2, X - 1.5, DOOR.z) && at(LOBBY), '出不来');
  g.ps[2].cmd.yaw = Math.PI; g.put(2, TURNSTILE.x, TURNSTILE.z - 1.3); g.tap(2, Use); assert.ok(at(MAZE), '转门进不了迷宫');
  g.door(); g.put(2, X - 1.5, DOOR.z); g.go(2, X + 1.5, DOOR.z, undefined, 1.5); assert.ok(at(LOBBY), '关着门却进去了');
  // 绕着外墙到处往里冲，只有总入口进得去
  for (const [x, z, dx, dz] of [[2.2, -1, 0, 1], [8, -1, 0, 1], [-5.5, -1, 0, 1], [-7, 3, 1, 0], [-10, 5.5, 0, 1], [14, 3, -1, 0]]) {
    g.put(2, X + x, Z + z, GROUND); g.go(2, X + x + dx * 3, Z + z + dz * 3, () => true, 1.5); assert.ok(!at(LOBBY) && !at(CONTROL) && !at(MAZE), `从 ${x} ${z} 进去了`);
  }
});

test('转门进迷宫：手电和对讲机留在外面，迷宫里没有光', () => {
  const g = setup(false), torch = (g.put(1, TURNSTILE.x, TURNSTILE.z - 1.3, GROUND), g.give(1, 'torch'));
  g.ps[1].cmd.yaw = Math.PI; g.tap(1, Use); g.run(0.5);
  const s = g.state(1);
  assert.ok(inZone(MAZE, s.x, s.y + 0.1, s.z), `没进去 ${s.x} ${s.z}`); assert.equal(s.holding, 0);
  assert.ok(!inZone(MAZE, torch.x, torch.y, torch.z));
  assert.ok(inDark(s.x, s.y + 1, s.z)); assert.ok(!inDark(X + 6, FLOOR + 1, Z + 4)); assert.ok(!inDark(torch.x, torch.y, torch.z));
});

test('隔音：关门后两边直接说话不通，对讲机照通；第一关仍然屏蔽对讲机', () => {
  const g = setup(), text = (from: number, word: string) => { const t = performance.now(); while (performance.now() - t < 310); /* 聊天有最短间隔 */ g.room.receive(g.ps[from].id, g.ps[from].ws, { t: 'chat', text: word }); return g.ps.map((p) => p.log.some((m) => m.t === 'chat' && m.text === word)); };
  assert.notEqual(roomAt(X + 6, FLOOR + 1, Z + 4), roomAt(X - 3, FLOOR + 1, Z + 8)); assert.equal(radioRoomAt(X + 6, FLOOR + 1, Z + 4), radioRoomAt(X - 3, FLOOR + 1, Z + 8));
  assert.deepEqual(puzzleRooms.map((r) => r.blocksRadio), [true, false]);
  assert.deepEqual(text(0, 'a'), [true, false, false]);
  g.give(0, 'mic', 'maze'); g.give(1, 'radio', 'maze'); g.give(2, 'radio', 'maze', 1);
  assert.deepEqual(text(0, 'b'), [true, true, true], '广播器传到所有对讲机');
  assert.deepEqual(text(1, 'c'), [true, true, false], '对讲机只传给广播器');
});

test('对讲机频道：本关的和岛上的互不相通，可以同时占用；同一频道一次一人', () => {
  const g = setup(), kinds = g.inner.props.map((b) => b.spawn), mic = kinds.find((k) => k.kind === 'mic')!, [a, b] = kinds.filter((k) => k.kind === 'radio' && k.net), [c, d] = kinds.filter((k) => k.kind === 'radio' && !k.net);
  assert.ok(hears(mic, a) && hears(a, mic) && !hears(a, b) && !hears(a, c) && !hears(c, mic) && hears(c, d) && !hears(a, a));
  g.put(0, X + 6, Z + 4.5); g.look(0, { x: X + 6, y: FLOOR + 1.3, z: Z + 3 }); g.ps[1].cmd.yaw = 0;
  const [m, r, i] = [g.give(0, 'mic', 'maze'), g.give(1, 'radio', 'maze'), g.give(2, 'radio')];
  g.put(1, X - 2, Z + 8.5); for (const p of g.ps) p.cmd.buttons = Use; g.run(0.1);
  assert.deepEqual([m.on, r.on, i.on], [true, false, true]);
  for (const p of g.ps) p.cmd.buttons = 0; g.run(0.1); assert.deepEqual([m.on, r.on, i.on], [false, false, false]);
});

test('断口：从入口走过去，助跑跳得过，拿着对讲机也行；不跳就掉下去，能从坑里绕回来；拿到码以后也出得来', () => {
  for (const loaded of [false, true]) {
    const g = setup(), z = cell(0, 0).z, s = g.state(1); if (loaded) g.give(1, 'radio', 'maze');
    assert.ok(g.walk(1, 8, 0), '走不到坡道'); assert.ok(g.go(1, X + 4.5, z), '上不去坡道');
    assert.ok(Math.abs(s.y - FLOOR - 1.6) < 0.05);
    g.go(1, X + 6.4, z, () => false, 3); g.run(0.5); assert.ok(s.y < FLOOR + 0.1, '不跳却过去了');
    assert.ok(g.go(1, cell(11, 0).x, z) && g.walk(1, 8, 0) && g.go(1, X + 4.5, z), '绕不回来');
    g.go(1, X + 8.25, z, (p) => p.x > X + 4.6, 3); g.run(0.5); assert.ok(s.y < FLOOR + 0.1, '太早起跳不该过得去');
    assert.ok(g.go(1, cell(11, 0).x, z) && g.walk(1, 8, 0) && g.go(1, X + 4.5, z), '绕不回来');
    assert.ok(g.go(1, X + 8.25, z, (p) => p.x > X + 5.15), `没跳过第一个断口 ${s.x} ${s.y - FLOOR}`); assert.ok(Math.abs(s.y - FLOOR - 2.2) < 0.05);
    if (!loaded) { g.go(1, X + 9.6, z); g.run(0.5); assert.ok(s.y < FLOOR + 0.1); assert.ok(g.walk(1, 8, 0) && g.go(1, X + 4.5, z) && g.go(1, X + 8.25, z, (p) => p.x > X + 5.15), '第二个坑绕不回来'); }
    assert.ok(g.go(1, X + 10.8, z, (p) => p.x > X + 8.55), `没跳过第二个断口 ${s.x} ${s.y - FLOOR}`); assert.ok(Math.abs(s.y - FLOOR - 2.9) < 0.05);
    g.look(1, STATIONS[1]); g.tap(1, Use); assert.equal(g.ps[0].log.filter((m) => m.t === 'morse' && m.station === 1).length, 1);
    assert.ok(g.go(1, cell(13, 0).x, z) && g.walk(1, 6, 1), '回不到入口');
  }
});

test('独木桥：一个人走得到头；走偏会摔下去、摔晕，还能重新上去', () => {
  const g = setup(), s = g.state(1), ramp = cell(0, 3).z;
  const climb = () => {
    assert.ok(g.go(1, X - 7.4, ramp) && g.go(1, X - 12.35, ramp), '上不去坡道');
    for (const { x, z, h } of HALL_STEPS.slice(1, 4)) {
      const from = s.z; assert.ok(g.go(1, (x[0] + x[1]) / 2, (z[0] + z[1]) / 2, (p) => p.z < from - 0.35), `没跳上 ${h}`); g.run(0.4);
      assert.ok(Math.abs(s.y - FLOOR - h) < 0.05, `应在 ${h}，却在 ${s.y - FLOOR}`);
    }
  };
  assert.ok(g.walk(1, 3, 0), '走不到大厅'); assert.ok(g.go(1, X - 8.6, Z + 10.6) && g.go(1, X - 7.4, Z + 11.2)); climb();
  g.go(1, X - 11, Z + 7.6, undefined, 2); g.run(0.5); assert.ok(s.y < FLOOR + 0.1 && s.daze > 0, '走偏了却没掉下去'); g.run(3);
  assert.ok(g.go(1, X - 8.6, Z + 10.6) && g.go(1, X - 7.4, Z + 11.2), '绕不回坡道'); climb();
  for (const [x, z] of BEAM) { assert.ok(g.go(1, x, z)); assert.ok(Math.abs(s.y - FLOOR - BEAM_H) < 0.05, `从桥上掉下去了 ${x} ${z}`); }
  assert.ok(g.go(1, X - 7.45, cell(0, 1).z, () => true), '跳不到终点'); g.run(0.4); assert.ok(Math.abs(s.y - FLOOR - BEAM_H) < 0.05);
  g.look(1, STATIONS[0]); g.tap(1, Use); assert.equal(g.ps[0].log.filter((m) => m.t === 'morse' && m.station === 0).length, 1);
});

test('三级高台：一个人跳得上去；从每个坑里都出得来', () => {
  const g = setup(false), z = cell(0, ROWS - 1).z, s = g.state(1); g.run(0.5); g.put(1, cell(5, 9).x, cell(5, 9).z); g.run(0.1);
  const up = (h: number) => assert.ok(Math.abs(s.y - FLOOR - h) < 0.05, `应在 ${h}，却在 ${s.y - FLOOR}`);
  assert.ok(g.walk(1, 5, 10));
  assert.ok(g.go(1, X - 7.35, z, (p) => p.x < X - 5.7)); up(0.9);
  assert.ok(g.go(1, X - 9.65, z, (p) => p.x < X - 7.6)); up(1.8);
  assert.ok(g.go(1, X - 12.15, z, (p) => p.x < X - 9.9)); up(2.7); g.look(1, STATIONS[3]); assert.ok(Math.hypot(s.x - STATIONS[3].x, s.z - STATIONS[3].z) < 1);
  assert.ok(g.go(1, cell(1, 10).x, z)); g.run(0.5); up(0); assert.ok(g.walk(1, 5, 9), '跳下来以后出不去');
  g.put(1, X - 8.6, z); assert.ok(g.go(1, X - 7.35, z, () => true) && g.go(1, cell(5, 10).x, z), '卡在前两级中间'); g.run(0.5); up(0);
});

test('铆钉：抓住就挂着，跳开能抓下一个，三个之后落在对面；挂着时够不到下一个；拿着东西抓不住', () => {
  const g = setup(), s = g.state(1), { cmd } = g.ps[1];
  const z = cell(0, ROWS - 1).z;
  assert.ok(g.walk(1, 7, 10) && g.go(1, X + 3.5, z), '走不到起点');
  assert.equal(pickRivet({ x: X + 4.15, y: s.y + eyeHeight(1.5), z }, -Math.PI / 2, 0.3), -1, '站着就够到了');
  /** 朝下一个铆钉跳出去，够得着就抓 */
  const leap = (n: number) => {
    let caught = false; const before = s.hang;
    for (let t = 0; t < 90 && !caught; t++) {
      g.look(1, RIVETS[n]); cmd.mz = 1;
      const near = s.hang !== before || !before ? pickRivet({ x: s.x, y: s.y + eyeHeight(s.h), z: s.z }, cmd.yaw, cmd.pitch) === n : false;
      cmd.buttons = Run | (before ? (t < 2 ? Jump : 0) : s.x > X + 4.1 ? Jump : 0) | (near ? Use : 0);
      g.tick(); caught = s.hang === n + 1;
    }
    cmd.mz = 0; cmd.buttons = 0; g.run(0.6);
    assert.equal(s.hang, n + 1, `没抓住第 ${n + 1} 个，在 ${s.x} ${s.y - FLOOR} ${s.z}`);
  };
  leap(0); const y = s.y; g.run(2); assert.equal(s.y, y, '挂着会往下掉');
  g.look(1, RIVETS[1]); g.tap(1, Use); assert.equal(s.hang, 1, '不跳就够到了下一个');
  leap(1); leap(2);
  cmd.yaw = -Math.PI / 2; cmd.mz = 1; cmd.buttons = Run | Jump; g.run(0.55); cmd.mz = 0; cmd.buttons = 0; g.run(0.3);
  assert.ok(s.x > X + 11.6 && Math.abs(s.y - FLOOR - 3) < 0.05, `没落到对面 ${s.x} ${s.y - FLOOR}`);
  assert.ok(g.go(1, cell(12, 10).x, z) && g.walk(1, 7, 10) && g.walk(1, 6, 1), '跳下来以后出不去');
  g.put(1, X + 6, z, FLOOR + 2.4); g.look(1, RIVETS[0]); cmd.buttons = Use; g.run(0.3); cmd.buttons = Crouch; g.run(1); assert.equal(s.hang, 0); assert.ok(s.y < FLOOR + 0.1, '蹲下应松手落地'); assert.equal(s.daze, 0);
  g.put(1, X + 6, z, FLOOR + 2.4); g.give(1, 'radio', 'maze'); g.look(1, RIVETS[0]); cmd.buttons = Use; g.tick(); g.tick(); assert.equal(s.hang, 0);
});

test('升降门：总控室按住对应的图形才开，松手就关，按错不开；门洞里有人时不落下', () => {
  const g = setup();
  HATCHES.forEach((h, n) => {
    const right = g.puzzle.question!.glyphs[n], at = (b: number) => { g.put(0, X + 1, GLYPH_BUTTONS[b].z); g.look(0, GLYPH_BUTTONS[b]); g.ps[0].cmd.buttons = Use; g.run(0.1); };
    const wrong = GLYPH_BUTTONS.findIndex((_, i) => !g.puzzle.question!.glyphs.includes(i));
    assert.ok(!g.isOpen(n)); at(wrong); assert.ok(!g.isOpen(n)); g.ps[0].cmd.buttons = 0; g.run(0.1);
    g.put(1, h.x + 0.9, h.z); assert.ok(!g.go(1, h.x - 0.9, h.z, undefined, 1), '关着却过去了');
    at(right); assert.ok(g.isOpen(n)); assert.ok(g.go(1, h.x, h.z), '开着却进不了门洞');
    g.ps[0].cmd.buttons = 0; g.run(0.3); assert.ok(g.isOpen(n), '压到人了');
    assert.ok(g.go(1, h.x - 0.9, h.z)); assert.ok(!g.isOpen(n), '松手后没关');
  });
});

test('完整流程：听码、查表、按地图上的顺序放板、提交；开门就中止', () => {
  const g = setup(), q = g.puzzle.question!, answer: number[] = [];
  STATIONS.forEach((s, i) => {
    g.press(1, s); g.tap(1, Use);
    const heard = g.ps[0].log.filter((m) => m.t === 'morse' && m.station === i);
    assert.equal(heard.length, 1, `第 ${i + 1} 台应响一次，响着时按不动`);
    answer[q.order[i]] = q.chart.indexOf((heard[0] as { code: number }).code);
    g.run(codeSeconds(3));
  });
  assert.deepEqual(answer, q.answer);
  const place = (symbol: number, slot: number) => {
    const b = g.inner.props.find((p) => p.spawn.kind === 'plate' && p.spawn.symbol === symbol)!;
    g.put(0, b.x, b.z - 0.8); g.look(0, b); g.tap(0, Use); assert.equal(g.state(0).holding, -b.id, `没抓到 ${symbol}`);
    g.put(0, SLOTS[slot].x, SLOTS[slot].z - 0.7); g.look(0, SLOTS[slot]); g.tap(0, Use); assert.equal(g.state(0).holding, 0);
  };
  const submit = () => { g.put(0, SUBMIT.x, SUBMIT.z - 0.8); g.look(0, SUBMIT); g.tap(0, Use); g.run(FACES * FACE_SECONDS); };
  answer.slice(0, 4).forEach(place); submit(); assert.equal(g.puzzle.state, 'wrong', '没放满算错');
  place(answer[4], 4); submit(); assert.equal(g.puzzle.state, 'solved');
  g.door(); assert.equal(g.puzzle.state, 'idle'); assert.ok(HATCHES.every((_, i) => g.isOpen(i)), '中止后升降门都开着');
  assert.ok(g.ps[2].log.every((m) => m.t !== 'maze' || !('answer' in m)), '答案不能发给客户端');
});

test('GM：一个人开局、遥控升降门、来回传送', { skip: !DEV_TOOLS }, () => {
  const g = setup(false), gm = (msg: Partial<MazeClientMsg>) => { g.room.receive(g.ps[1].id, g.ps[1].ws, { t: 'maze-gm', ...msg } as MazeClientMsg); g.run(0.1); };
  g.put(0, X, Z - 19, GROUND); g.put(1, X, Z - 21, GROUND); g.run(0.1);
  gm({ act: 'start' }); g.run(1); assert.equal(g.puzzle.state, 'open', '总控室没人也不中止');
  const torch = g.give(1, 'torch'); gm({ act: 'go', i: 1 });
  const s = g.state(1); assert.ok(inZone(MAZE, s.x, s.y + 0.1, s.z)); assert.equal(s.holding, 0); assert.ok(!inZone(MAZE, torch.x, torch.y, torch.z), '光源不能跟着进来');
  assert.ok(!g.isOpen(0)); gm({ act: 'hatch', i: 0 }); assert.ok(g.isOpen(0) && !g.isOpen(1)); gm({ act: 'hatch', i: 0 }); assert.ok(!g.isOpen(0));
  gm({ act: 'go', i: 0 }); assert.ok(inZone(CONTROL, s.x, s.y + 0.1, s.z));
  g.door(); g.put(0, X, Z - 19, GROUND); gm({ act: 'go', i: 0 }); assert.ok(g.inner.doors.isShut(DOOR_NO));
  gm({ act: 'go', i: 1 }); assert.ok(!g.inner.doors.isShut(DOOR_NO)); assert.equal(g.puzzle.state, 'open', '离开总控室，门自动打开，但这一局继续');
  STATIONS.forEach((at, i) => {
    gm({ act: 'go', i: 2 + i }); g.run(0.5);
    assert.ok(Math.hypot(s.x - at.x, s.z - at.z) < 0.6 && Math.abs(s.y - at.y + 1.3) < 0.05, `第 ${i} 台没站住`);
    g.look(1, at); g.tap(1, Use); assert.ok(g.puzzle.busy(i), `第 ${i} 台按不到`);
  });
  for (const i of [-1, 9, 0.5, '0x', null]) for (const act of ['go', 'hatch'] as const) gm({ act, i: i as number });
  gm({ act: 'stop' }); assert.equal(g.puzzle.state, 'idle'); assert.ok(g.isOpen(0) && g.isOpen(1));
});

test('总控室没人了就自动开门，哪怕迷宫里还有人；重开一局时对讲机回到入口', () => {
  const g = setup(), radio = g.inner.props.find((b) => b.spawn.net && b.spawn.kind === 'radio')!;
  Object.assign(radio, { x: X + 9, y: FLOOR + 0.15, z: Z + 22 });
  g.put(0, X, Z - 19, GROUND); g.run(0.1); assert.ok(!g.inner.doors.isShut(DOOR_NO));
  g.run(1); g.door(); assert.ok(Math.hypot(radio.x - radio.spawn.x, radio.z - radio.spawn.z) < 0.1);
});

test('场地：每一格都走得到，升降门后面的除外；要用的地方都在升降门的正确一侧', () => {
  assert.deepEqual([ART.length, ...new Set(ART.map((l) => l.length))], [ROWS * 2 - 1, COLS * 2 - 1]); assert.equal(HATCHES.length, 2);
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) if (ART[r * 2][c * 2] === '.' && !LANES(c, r)) route([6, 1], [c, r], true);
  for (const to of [[0, 0], [8, 0], [11, 0], [7, 10], [12, 10]] as Spot[]) route([6, 1], to);
  for (const to of [[0, 4], [5, 10], [1, 10]] as Spot[]) { assert.throws(() => route([6, 1], to)); route([6, 1], to, true); }
});

test('场地：每扇升降门挡着的正是 HATCH_STATIONS 写的那台摩斯机', () => {
  HATCHES.forEach((h, i) => {
    const s = STATIONS[HATCH_STATIONS[i]], inside = here({ x: h.x - 0.8, z: h.z }), at = here(s);
    route(inside, LANES(...at) ? [1, ROWS - 1] : at);
  });
});

test('场地：除了转门里的小厅，和独木桥大厅，路宽只容一人', () => {
  assert.ok(LANE > RADIUS * 2 && LANE < RADIUS * 4);
  // 任何一处 1 米见方的空地都放不下：两人并排至少要这么宽
  const wall = (x: number, z: number) => [...solidsNear(x, z)].some((s) => s.kind === 'box' && s.y1 > FLOOR + 3 && s.y0 < FLOOR + 1 && probe(s, x, z).dist < 0);
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    if (ART[r * 2][c * 2] !== '.' || (c >= 5 && c <= 7 && r <= 1) || (c <= 3 && r <= 3)) continue;
    const p = cell(c, r), d = 0.501;
    assert.ok([[d, d], [d, -d], [-d, d], [-d, -d]].every(([x, z]) => wall(p.x + x, p.z + z)), `${c} ${r} 四角应是墙`);
  }
});

test('摩斯机：一部分只闪灯，一部分只出声', () => {
  assert.deepEqual(new Set(STATIONS.map((s) => s.by)), new Set(['light', 'sound']));
});

test('场地：地形不会从地板里冒出来', () => {
  for (const { x, z } of [CONTROL, MAZE]) for (let a = x[0]; a <= x[1]; a += 0.5) for (let b = z[0]; b <= z[1]; b += 0.5) assert.ok(terrainHeight(a, b) < FLOOR - 0.05, `${a} ${b}`);
});

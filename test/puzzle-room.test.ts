import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { WebSocket } from 'ws';
import type { LiveProp } from '../server/props.ts';
import { Room } from '../server/room.ts';
import { DOOR, DOOR_BUTTONS, inside, SITE } from '../shared/levels/fog-glass/layout.ts';
import { SLIDE_SECONDS } from '../shared/levels/level.ts';
import { pickDoorButton } from '../shared/player/interact.ts';
import { Btn, type Command, eyeHeight, type PlayerState } from '../shared/player/sim.ts';
import type { ServerMsg } from '../shared/protocol.ts';
import type { DoorState } from '../shared/world/map.ts';
import { GROUND } from '../shared/world/terrain.ts';

const { x: X, z: Z } = SITE;

/** 0 号在 A 房，1 号在 B 房，2 号在门外 */
function setup() {
  const room = new Room('TEST');
  const ps = [[X - 2, Z + 2.55], [X + 2, Z + 2.55], [X, Z - 4.45]].map(([x, z], i) => {
    const log: ServerMsg[] = [], ws = { OPEN: 1, readyState: 1, close() {}, send: (d: string) => { log.push(JSON.parse(d)); } } as unknown as WebSocket;
    return { ws, log, x, z, id: room.join(ws, `P${i}`, null)!, seq: 0, cmd: { buttons: 0, mx: 0, mz: 0, yaw: 0, pitch: 0 } as Omit<Command, 'seq'> };
  });
  const inner = room as unknown as { world: Map<number, PlayerState>; props: LiveProp[]; doors: DoorState };
  const state = (i: number) => inner.world.get(ps[i].id)!;
  const run = (s: number) => { for (let t = 0; t < s * 60; t++) { for (const p of ps) room.receive(p.id, p.ws, { t: 'c', c: [[++p.seq, p.cmd.buttons, p.cmd.mx, p.cmd.mz, p.cmd.yaw, p.cmd.pitch]] }); room.tick(); } };
  const put = (i: number, x: number, z: number) => Object.assign(state(i), { x, y: GROUND + 0.1, z, vx: 0, vz: 0 });
  const press = (i: number, side = i) => {
    const b = DOOR_BUTTONS[side], p = ps[i]; put(i, b.x, Z + 0.85);
    Object.assign(p.cmd, { yaw: 0, pitch: Math.atan2(b.y - state(i).y - eyeHeight(1.5), Z + 0.85 - b.z) }); run(0.05);
    p.cmd.buttons = Btn.Use; run(0.05); p.cmd.buttons = 0; run(0.05);
  };
  const hold = (i: number, kind: string) => { const b = inner.props.find((q) => q.spawn.kind === kind)!; b.holder = ps[i].id; state(i).holding = -b.id; return b; };
  /** 从门外（或门里）正对门洞跑过去，过得去吗 */
  const passes = (i: number, side: number, dir: 1 | -1) => {
    put(i, X + side * DOOR.off, DOOR.z - dir * 1.5); Object.assign(ps[i].cmd, { yaw: dir > 0 ? Math.PI : 0, mz: 1, buttons: Btn.Run | Btn.Jump }); run(1.2);
    Object.assign(ps[i].cmd, { mz: 0, buttons: 0 });
    return (state(i).z - DOOR.z) * dir > 0;
  };
  const chat = (i: number, text: string) => { room.receive(ps[i].id, ps[i].ws, { t: 'chat', text }); return ps.map((p) => p.log.some((m) => m.t === 'chat' && m.text === text)); };
  ps.forEach((p, i) => put(i, p.x, p.z)); run(1);
  return { room, ps, inner, state, run, put, press, hold, passes, chat, shut: () => inner.doors.isShut(0) };
}

test('推拉门：平时开着能走；任一间按下就都关上，两边都过不去；另一间再按又都打开', () => {
  const g = setup();
  for (const side of [-1, 1]) for (const dir of [1, -1] as const) assert.ok(g.passes(2, side, dir), `开着却过不去 ${side} ${dir}`);
  g.put(2, X, Z - 4.45); g.press(0); assert.ok(g.shut()); g.run(SLIDE_SECONDS);
  assert.deepEqual(g.ps.map((p) => p.log.findLast((m) => m.t === 'doors')), g.ps.map(() => ({ t: 'doors', shut: [0] })));
  for (const side of [-1, 1]) for (const dir of [1, -1] as const) assert.ok(!g.passes(2, side, dir), `关着却过去了 ${side} ${dir}`);
  g.put(2, X, Z - 4.45); g.press(1); assert.ok(!g.shut());
});

test('门还在滑动时按不动；门外按不到', () => {
  const g = setup(); g.press(0); g.press(1); assert.ok(g.shut(), '两人先后按下，不应刚关上又打开');
  const at = (x: number, z: number, yaw: number) => pickDoorButton({ x, y: GROUND + 0.1, z, h: 1.5 }, yaw, 0);
  for (const b of DOOR_BUTTONS) { assert.equal(at(b.x, Z + 0.85, 0), 0); assert.equal(at(b.x, Z + 0.85, Math.PI), -1); assert.equal(at(b.x, Z - 0.65, Math.PI), -1, '隔着墙'); assert.equal(at(b.x, Z + 2.55, 0), -1, '太远'); }
});

test('关门才隔音；不同游戏房间的门互不影响', () => {
  const g = setup(), other = setup();
  assert.deepEqual(g.chat(0, 'a'), [true, true, true]);
  g.press(0); other.run(0.1); g.ps.forEach((p, i) => i || p.log.splice(0));
  (g.ps[0] as { ws: WebSocket }); (g.room as unknown as { players: Map<number, { chatAt: number }> }).players.forEach((p) => { p.chatAt = -Infinity; });
  assert.deepEqual(g.chat(0, 'b'), [true, false, false]);
  assert.ok(!other.shut()); assert.ok(other.passes(2, -1, 1)); assert.ok(!g.passes(2, -1, 1));
});

test('站在门洞里、停在门洞里的东西会被推出来，不会卡在门里', () => {
  const g = setup(), ball = g.inner.props.find((b) => b.spawn.kind === 'ball')!;
  g.put(2, X - DOOR.off, DOOR.z); Object.assign(ball, { x: X + DOOR.off, y: GROUND + 0.1 + ball.r, z: DOOR.z + 0.02, vx: 0, vy: 0, vz: 0, asleep: true });
  g.press(0); g.run(1);
  assert.ok(Math.abs(g.state(2).z - DOOR.z) > 0.29); assert.ok(Math.abs(ball.z - DOOR.z) > ball.r);
});

test('关门时，被带走的本关道具回到原位；还在本间的和别处的东西不动', () => {
  const g = setup(), home = (b: LiveProp) => Math.hypot(b.x - b.spawn.x, b.z - b.spawn.z) < 0.05;
  const lens = g.hold(2, 'lens'), cloth = g.hold(1, 'cloth'), kettle = g.hold(0, 'kettle'), ice = g.inner.props.find((b) => b.spawn.kind === 'ice')!;
  const torch = g.inner.props.find((b) => b.spawn.kind === 'torch')!;
  Object.assign(ice, { x: X - 10, y: GROUND + 1, z: Z - 8, asleep: false }); Object.assign(torch, { x: X + 2, y: GROUND + 1, z: Z + 4.5, asleep: false });
  g.run(0.5); g.press(0); g.run(0.5);
  assert.ok(home(lens) && home(cloth) && home(ice)); assert.deepEqual([g.state(2).holding, g.state(1).holding], [0, 0]);
  assert.equal(g.state(0).holding, -kettle.id, '热水壶本来就属于 A 房'); assert.ok(inside(torch));
});

test('里面没人了，门自动打开；后来的人知道门的状态', () => {
  const g = setup(); g.press(0);
  const log: ServerMsg[] = [], ws = { OPEN: 1, readyState: 1, close() {}, send: (d: string) => { log.push(JSON.parse(d)); } } as unknown as WebSocket;
  g.room.join(ws, 'late', null); assert.deepEqual(log.find((m) => m.t === 'doors'), { t: 'doors', shut: [0] });
  g.room.leave(g.ps[0].id, g.ps[0].ws); g.run(1); assert.ok(g.shut(), 'B 房还有人');
  g.room.leave(g.ps[1].id, g.ps[1].ws); g.run(0.1); assert.ok(!g.shut());
});

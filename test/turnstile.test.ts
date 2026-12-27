// 转门是通用组件，第二关在用。这里另外在第一关的两个门洞处临时各装一扇来测。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { WebSocket } from 'ws';
import { Room } from '../server/room.ts';
import { DOOR, GLASS, inside, SITE } from '../shared/levels/fog-glass/layout.ts';
import { pickTarget, pickTurnstile } from '../shared/player/interact.ts';
import { Btn, type Command, type PlayerState } from '../shared/player/sim.ts';
import type { ServerMsg } from '../shared/protocol.ts';
import { DoorState, gates, propSpawns, turnstiles, useDoors } from '../shared/world/map.ts';
import { solid } from '../shared/world/solid.ts';
import { GROUND } from '../shared/world/terrain.ts';

const FIRST = turnstiles.length; // 下面临时装的两扇的序号从这里开始
const { x: X } = SITE;
const SPOT = { ...DOOR, hz: 0.7 };
for (const side of [-1, 1] as const) {
  turnstiles.push({ ...SPOT, x: X + side * SPOT.off, y: GROUND, aside: side < 0 ? 1 : -1, accent: '' });
  gates.push(solid('box', X + side * SPOT.off, SPOT.z, GROUND - 0.5, SPOT.top, SPOT.hx, SPOT.hz, ''));
}
useDoors(new DoorState());

/** 1 号在 A 房、2 号在 B 房，面对玻璃 */
function setup() {
  const room = new Room('TEST'), log: ServerMsg[][] = [[], []];
  const ps = [0, 1].map((i) => {
    const ws = { OPEN: 1, readyState: 1, close() {}, send: (d: string) => { const m = JSON.parse(d) as ServerMsg; if (m.t !== 's') log[i].push(m); } } as unknown as WebSocket;
    return { ws, id: room.join(ws, `P${i}`, null)!, seq: 0, cmd: { buttons: 0, mx: 0, mz: 0, yaw: i ? Math.PI / 2 : -Math.PI / 2, pitch: 0 } as Omit<Command, 'seq'> };
  });
  const inner = room as unknown as { world: Map<number, PlayerState>; props: { id: number; x: number; y: number; z: number; r: number; vx: number; vy: number; vz: number; holder: number; asleep: boolean }[]; };
  const state = (i: number) => inner.world.get(ps[i].id)!;
  const run = (s: number) => { for (let t = 0; t < s * 60; t++) { for (const p of ps) room.receive(p.id, p.ws, { t: 'c', c: [[++p.seq, p.cmd.buttons, p.cmd.mx, p.cmd.mz, p.cmd.yaw, p.cmd.pitch]] }); room.tick(); } };
  const put = (i: number, x: number, z = GLASS.z) => Object.assign(state(i), { x, y: GROUND + 0.1, z, vx: 0, vz: 0 });
  const hold = (i: number, kind: string, nth = 0) => { const b = inner.props.filter((_, k) => propSpawns[k].kind === kind)[nth]; b.holder = ps[i].id; state(i).holding = -b.id; };
  put(0, X - 0.8); put(1, X + 0.8); run(0.1);
  return { room, ps, log, inner, state, run, put, hold };
}

test('转门：点一下到另一侧，手里的东西留在来的那一侧', () => {
  for (const side of [-1, 1]) for (const kind of ['torch', 'radio', 'ball', 'cloth', 'kettle']) for (const inward of [true, false]) {
    const g = setup(), dir = inward ? 1 : -1;
    g.put(0, X + side * 3, SPOT.z - dir * 1.3); g.state(0).y = GROUND + 0.1;
    g.hold(0, kind, kind === 'ball' ? 6 : 0); // 最大的球
    const b = g.inner.props[-g.state(0).holding - 1];
    Object.assign(g.ps[0].cmd, { yaw: inward ? Math.PI : 0, buttons: Btn.Use }); g.run(0.5);
    g.ps[0].cmd.buttons = 0; g.run(1);
    const s = g.state(0), what = `${kind} ${side} ${inward ? '进' : '出'}`;
    assert.ok((s.z - SPOT.z) * dir > 0.9, `${what}：没走过去，停在 ${s.x} ${s.z}`);
    assert.ok((s.z - SPOT.z) * dir < 1.5, `${what}：按着不放不应反复穿过`);
    assert.equal(g.log[1].filter((m) => m.t === 'spin').length, 1, '转门应转一次，对面也看得到');
    assert.equal(s.holding, 0, what);
    assert.equal(!inside(b), inward, `${what}：东西落在了 ${b.x} ${b.y} ${b.z}`);
    assert.ok(Math.hypot(b.x - X - side * 3, b.z - SPOT.z) < 3.5, `${what}：离门口太远 ${b.x} ${b.z}`);
  }
});

test('转门：抱着的队友留在门外，他手里的东西也带不进去；东西扔不进、隔门抓不到', () => {
  const g = setup();
  g.put(0, X - 3, SPOT.z - 1.3); g.hold(1, 'radio');
  const radio = g.inner.props[-g.state(1).holding - 1];
  g.state(0).holding = g.ps[1].id; g.state(1).held = g.ps[0].id;
  Object.assign(g.ps[0].cmd, { yaw: Math.PI, buttons: Btn.Use }); g.run(0.1); g.ps[0].cmd.buttons = 0; g.run(0.3);
  const zone = (o: { x: number; y: number; z: number }) => (inside(o) ? 1 : 0);
  assert.equal(zone(g.state(0)), 1); assert.equal(g.state(1).held, 0); assert.equal(zone(g.state(1)), 0); assert.equal(zone(radio), 0);

  for (const b of g.inner.props) for (const x of [X - 3.6, X - 3, X - 2.4]) {
    Object.assign(b, { x, y: GROUND + 1.2, z: SPOT.z - 1.8, vx: 0, vy: 1, vz: 13, holder: 0, asleep: false });
    for (let t = 0; t < 60; t++) { g.room.tick(); assert.equal(zone(b), 0, `物品 ${b.id} 飞进了房间`); }
    Object.assign(b, { x: X, z: -40, asleep: true });
  }
  const prop = { id: 1, x: X - 3.5, y: GROUND + 1, z: SPOT.z - 0.8, r: 0.12, holder: 0 };
  assert.equal(pickTarget({ ...g.state(0), x: X - 3.5, y: GROUND + 0.1, z: SPOT.z + 0.96 }, 0, -0.35, [], [{ ...prop, z: SPOT.z - 0.3 }]), 0);
  assert.equal(pickTarget({ ...g.state(0), x: X - 3.5, y: GROUND, z: SPOT.z - 1.7 }, Math.PI, -0.35, [], [prop]), -1, '门外照常能抓');
});

test('转门：走不过去；太远、没对准或从侧面都点不到', () => {
  for (const x of [X - 3.6, X - 3, X - 2.4]) for (const dir of [1, -1]) {
    const g = setup(); g.put(0, x, SPOT.z - dir * 1.5);
    Object.assign(g.ps[0].cmd, { yaw: dir > 0 ? Math.PI : 0, mz: 1, buttons: Btn.Run | Btn.Jump }); g.run(2);
    assert.ok((g.state(0).z - SPOT.z) * dir < -SPOT.hz, `${x} ${dir} 走过去了`);
  }
  const at = (x: number, z: number, yaw: number, pitch = 0) => pickTurnstile({ x, y: GROUND, z, h: 1.5 }, yaw, pitch);
  assert.equal(at(X - 3, SPOT.z - 1, Math.PI), FIRST); assert.equal(at(X + 3, SPOT.z + 1, 0), FIRST + 1);
  assert.equal(at(X - 3, SPOT.z - 2.5, Math.PI), -1, '太远');
  assert.equal(at(X - 3, SPOT.z - 1, 0), -1, '背对');
  assert.equal(at(X - 3, SPOT.z - 1, Math.PI, 1.3), -1, '看着门楣上方');
  assert.equal(at(X - 1.6, SPOT.z - 0.4, Math.PI / 2), -1, '侧面');
});

test('转门：踩在头上的人留在原处', () => {
  const g = setup(); g.put(0, X - 3, SPOT.z - 1.3); g.state(0).y = GROUND;
  Object.assign(g.state(1), { x: X - 3, y: GROUND + 1.5, z: SPOT.z - 1.3, vx: 0, vz: 0 }); g.run(0.1);
  assert.equal(g.state(1).ride, g.ps[0].id);
  Object.assign(g.ps[0].cmd, { yaw: Math.PI, buttons: Btn.Use }); g.run(0.1); g.ps[0].cmd.buttons = 0; g.run(1);
  const [a, b] = [g.state(0), g.state(1)];
  assert.deepEqual([inside(a), inside(b)], [true, false]);
});

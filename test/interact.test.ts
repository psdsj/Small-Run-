import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { WebSocket } from 'ws';
import { Room } from '../server/room.ts';
import { propSpawns } from '../shared/world/map.ts';
import { GROUND } from '../shared/world/terrain.ts';
import type { ServerMsg } from '../shared/protocol.ts';
import { Btn, type Command, type PlayerState } from '../shared/player/sim.ts';

type Snap = Extract<ServerMsg, { t: 's' }>;
/** 用假连接驱动真实的 Room，逐 tick 前进 */
function setup(count: number) {
  const room = new Room('TEST');
  const players = Array.from({ length: count }, (_, i) => {
    const p = { id: 0, seq: 0, snap: null as Snap | null, cmd: { buttons: 0, mx: 0, mz: 0, yaw: 0, pitch: 0 } as Omit<Command, 'seq'>, ws: null as unknown as WebSocket };
    p.ws = { OPEN: 1, readyState: 1, close() {}, send: (d: string) => { const m = JSON.parse(d) as ServerMsg; if (m.t === 's') p.snap = m; } } as unknown as WebSocket;
    p.id = room.join(p.ws, `P${i}`, i, null)!;
    return p;
  });
  const state = (i: number) => (room as unknown as { world: Map<number, PlayerState> }).world.get(players[i].id)!;
  const run = (seconds: number) => {
    for (let t = 0; t < seconds * 60; t++) {
      for (const p of players) room.receive(p.id, p.ws, { t: 'c', c: [[++p.seq, p.cmd.buttons, p.cmd.mx, p.cmd.mz, p.cmd.yaw, p.cmd.pitch]] });
      room.tick();
    }
  };
  const ball = (id: number) => { const [, x, y, z, holder] = players[0].snap!.b[id - 1]; return { x, y, z, holder }; };
  const isOn = (id: number) => players[0].snap!.b[id - 1][6] === 1;
  const tap = (i: number, b: number) => { players[i].cmd.buttons |= b; run(0.05); players[i].cmd.buttons &= ~b; run(0.05); };
  return { room, players, state, run, ball, isOn, tap };
}
/** 站到球的南侧并低头看着它 */
function face(g: ReturnType<typeof setup>, i: number, id: number) {
  g.run(0.1);
  const b = g.ball(id), s = g.state(i);
  Object.assign(s, { x: b.x, y: GROUND, z: b.z + 1 });
  Object.assign(g.players[i].cmd, { yaw: 0, pitch: Math.atan2(b.y - (s.y + 1.35), 1) });
  g.run(0.05);
}

test('左键抓球，球跟着走；轻点右键放下，长按右键扔远', () => {
  for (const throwIt of [false, true]) {
    const g = setup(1);
    face(g, 0, 4);
    g.tap(0, Btn.Use);
    assert.equal(g.state(0).holding, -4);
    assert.equal(g.ball(4).holder, 1);
    g.players[0].cmd = { buttons: 0, mx: 0, mz: 1, yaw: Math.PI, pitch: 0.2 };
    g.run(0.5);
    g.players[0].cmd.mz = 0; g.run(0.3);
    const s = g.state(0), held = g.ball(4);
    assert.ok(Math.hypot(held.x - s.x, held.z - s.z) < 0.8 && held.z > s.z, '应在身前');
    if (throwIt) { g.players[0].cmd.buttons = Btn.Drop; g.run(0.9); g.players[0].cmd.buttons = 0; g.run(1); } else { g.tap(0, Btn.Drop); g.run(1); }
    assert.equal(s.holding, 0);
    const d = Math.hypot(g.ball(4).x - s.x, g.ball(4).z - s.z);
    if (throwIt) assert.ok(d > 4, `只扔出 ${d}m`); else assert.ok(d < 1.5, `放下却滚了 ${d}m`);
  }
});

test('蓄力越久越远；举过头顶长按是沿视线抛投，抱在身前长按是踢', () => {
  const distance = (seconds: number, raised: boolean) => {
    const g = setup(1); face(g, 0, 4); g.tap(0, Btn.Use);
    const arm = raised ? Btn.RaiseL : 0;
    g.players[0].cmd = { buttons: arm, mx: 0, mz: 0, yaw: Math.PI / 2, pitch: 0 }; g.run(0.5);
    g.players[0].cmd.buttons = arm | Btn.Drop; g.run(seconds);
    g.players[0].cmd.buttons = arm; g.run(0.05);
    const live = (g.room as unknown as { props: { vx: number; vy: number }[] }).props[3];
    return { speed: Math.abs(live.vx), rise: live.vy };
  };
  const short = distance(0.3, false), full = distance(1, false), over = distance(2, false), high = distance(1, true);
  assert.ok(short.speed < 3.2 && full.speed > 8 && high.speed > 8.5 && Math.abs(full.speed - over.speed) < 0.2, JSON.stringify({ short, full, over }));
  assert.ok(full.rise > 7 && high.rise < 0, JSON.stringify({ full, high }));
});

test('背对或太远抓不到；可以从别人手里抢球', () => {
  const g = setup(2);
  face(g, 0, 4);
  g.players[0].cmd.yaw = Math.PI; g.tap(0, Btn.Use);
  assert.equal(g.state(0).holding, 0);
  g.players[0].cmd.yaw = 0; g.state(0).z += 1.5; g.tap(0, Btn.Use);
  assert.equal(g.state(0).holding, 0);
  face(g, 0, 4); g.tap(0, Btn.Use); assert.equal(g.state(0).holding, -4);
  g.players[0].cmd.pitch = 0;
  Object.assign(g.state(1), { x: g.state(0).x, y: GROUND, z: g.state(0).z - 1.7 });
  Object.assign(g.players[1].cmd, { yaw: Math.PI, pitch: -0.55 });
  g.tap(1, Btn.Use);
  assert.deepEqual([g.state(0).holding, g.state(1).holding, g.ball(4).holder], [0, -4, 2]);
});

test('抱起队友直接举在头顶，对方跳上红色高台', () => {
  const g = setup(2);
  Object.assign(g.state(0), { x: 0, y: GROUND, z: -15 }); Object.assign(g.state(1), { x: 0, y: GROUND, z: -14 });
  g.players[0].cmd.yaw = Math.PI; g.run(0.1);
  g.tap(0, Btn.Use);
  assert.equal(g.state(0).holding, 2); assert.equal(g.state(1).held, 1);
  g.players[0].cmd = { buttons: 0, mx: 0, mz: 1, yaw: 0, pitch: 0 };
  g.run(1);
  const top = g.state(1);
  assert.ok(Math.abs(top.y - (GROUND + 1.55)) < 0.02, `高度 ${top.y}`);
  g.players[1].cmd.buttons = Btn.Jump; g.run(0.05); g.players[1].cmd.buttons = 0; g.run(1);
  assert.equal(top.held, 0); assert.equal(top.ride, 1, '挣脱后落在同伴头上');
  Object.assign(g.players[1].cmd, { mz: 1, buttons: Btn.Jump }); g.run(1.3);
  assert.ok(Math.abs(top.y - (GROUND + 2.6)) < 0.02, `没上去：${top.y}`);
});

test('放下队友时落在身前；可以抢走别人举着的队友', () => {
  const g = setup(3);
  [15, 14].forEach((z, i) => Object.assign(g.state(i), { x: 5, y: GROUND, z })); Object.assign(g.state(2), { x: 5, y: GROUND, z: 15.9 });
  g.run(0.1); g.tap(0, Btn.Use); assert.equal(g.state(1).held, 1);
  g.players[2].cmd.pitch = 0.6; g.tap(2, Btn.Use);
  assert.deepEqual([g.state(0).holding, g.state(2).holding, g.state(1).held], [0, 2, 3]);
  Object.assign(g.players[2].cmd, { yaw: Math.PI, pitch: 0 }); g.tap(2, Btn.Drop); g.run(1);
  assert.equal(g.state(1).held, 0);
  assert.ok(Math.abs(g.state(1).y - GROUND) < 0.01 && g.state(1).z > g.state(2).z + 0.4);
  assert.equal(g.state(1).daze, 0);
});

test('隔着墙不能把球或人塞过去', () => {
  for (const what of ['ball', 'player'] as const) {
    const g = setup(2);
    if (what === 'ball') face(g, 0, 4);
    else { Object.assign(g.state(0), { x: 5, y: GROUND, z: 14 }); Object.assign(g.state(1), { x: 5, y: GROUND, z: 13 }); g.run(0.1); }
    g.tap(0, Btn.Use);
    assert.notEqual(g.state(0).holding, 0);
    // 球对着隧道南墙，人（举在头顶，更高）对着红色高台
    const [x0, z0] = what === 'ball' ? [-12, -4] : [0, -15.5];
    Object.assign(g.state(0), { x: x0, y: GROUND, z: z0 });
    g.players[0].cmd = { buttons: 0, mx: 0, mz: 1, yaw: 0, pitch: 0 };
    g.run(1);
    g.tap(0, Btn.Drop); g.run(0.5);
    const z = what === 'ball' ? g.ball(4).z : g.state(1).z;
    assert.ok(z > (what === 'ball' ? -4.6 : -16), `${what} 穿墙到了 ${z}`);
  }
});

test('三人互相举成一摞；不能抱起托着自己的人；中间的人掉线会散开', () => {
  const g = setup(3);
  [15, 14, 13].forEach((z, i) => Object.assign(g.state(i), { x: 5, y: GROUND, z }));
  g.run(0.1);
  g.tap(1, Btn.Use);
  g.tap(0, Btn.Use);
  g.run(1);
  assert.deepEqual([g.state(1).held, g.state(2).held], [1, 2]);
  assert.ok(g.state(2).y > GROUND + 3);
  g.players[2].cmd.pitch = -1.5; g.tap(2, Btn.Use);
  assert.equal(g.state(2).holding, 0);
  const c = g.state(2);
  g.room.leave(2, g.players[1].ws); g.players.splice(1, 1); g.run(1.5);
  assert.equal(c.held, 0); assert.equal(g.state(0).holding, 0);
  assert.ok(c.y < GROUND + 1.6);
});

test('球不会穿地或飞走，掉海里会回来', () => {
  const g = setup(1);
  g.run(0.1);
  const live = (g.room as unknown as { props: { x: number; y: number; z: number; vx: number; vy: number; vz: number; asleep: boolean }[] }).props;
  live.slice(0, 7).forEach((b, i) => { const a = i * 0.9; Object.assign(b, { y: b.y + 3, vx: Math.cos(a) * 14, vy: 6, vz: Math.sin(a) * 14, asleep: false }); });
  g.run(20);
  live.forEach((b) => assert.ok(b.y > -0.7 && b.y < 8 && Math.hypot(b.x, b.z) < 90, JSON.stringify(b)));
  Object.assign(live[0], { x: 80, z: 0, y: 1, asleep: false }); g.run(4);
  assert.ok(Math.hypot(live[0].x - propSpawns[0].x, live[0].z - propSpawns[0].z) < 3);
});

test('摔晕会松手', () => {
  const g = setup(1); face(g, 0, 4); g.tap(0, Btn.Use); assert.equal(g.state(0).holding, -4);
  Object.assign(g.state(0), { y: GROUND + 5, grounded: false, airTop: GROUND + 5 });
  g.run(1.2);
  assert.ok(g.state(0).daze > 0); assert.equal(g.state(0).holding, 0);
});

test('聊天：发给所有人、清理控制字符、限长限速', () => {
  const g = setup(2), got: string[] = [];
  const old = g.players[1].ws.send.bind(g.players[1].ws) as (d: string) => void;
  Object.assign(g.players[1].ws, { send: (d: string) => { const m = JSON.parse(d) as ServerMsg; if (m.t === 'chat') got.push(m.text); old(d); } });
  const say = (text: unknown) => g.room.receive(1, g.players[0].ws, { t: 'chat', text } as never);
  say('  你好\u0007 '); say('太快了'); say(5);
  assert.deepEqual(got, ['你好']);
});

test('踢从脚前出发；坐着时踢不了，只是从胸前送出', () => {
  const go = (sit: boolean) => {
    const g = setup(1); face(g, 0, 4); g.tap(0, Btn.Use);
    const base = sit ? Btn.Sit : 0;
    g.players[0].cmd = { buttons: base, mx: 0, mz: 0, yaw: Math.PI, pitch: 0 }; g.run(0.5);
    g.players[0].cmd.buttons = base | Btn.Drop; g.run(1.1);
    g.players[0].cmd.buttons = base; g.run(1 / 60);
    const b = (g.room as unknown as { props: { y: number; vz: number; vy: number }[] }).props[3];
    return { up: b.y - GROUND, speed: Math.hypot(b.vz, b.vy) };
  };
  const kick = go(false), lob = go(true);
  assert.ok(kick.speed > 11 && kick.up < 0.8, JSON.stringify(kick));
  assert.ok(lob.speed < 9.1, JSON.stringify(lob));
});

test('手电：左键开关，放下后仍亮着', () => {
  const g = setup(1); face(g, 0, 8); g.tap(0, Btn.Use);
  assert.equal(g.state(0).holding, -8); assert.equal(g.isOn(8), false, '拿起时不应顺带打开');
  g.tap(0, Btn.Use); assert.equal(g.isOn(8), true);
  g.tap(0, Btn.Drop); g.run(0.5); assert.equal(g.isOn(8), true);
  g.tap(0, Btn.Use); g.tap(0, Btn.Use); assert.equal(g.isOn(8), false);
});

test('对讲机：按住说话、松开停止，同时只能一人说；放手、掉线、切后台都会让出频道', () => {
  const g = setup(2);
  face(g, 0, 11); g.tap(0, Btn.Use); face(g, 1, 12); g.tap(1, Btn.Use);
  assert.deepEqual([g.state(0).holding, g.state(1).holding], [-11, -12]);
  const hold = (i: number, on: boolean) => { g.players[i].cmd.buttons = on ? Btn.Use : 0; g.run(0.1); return [g.isOn(11), g.isOn(12)]; };
  assert.deepEqual(hold(0, true), [true, false]);
  assert.deepEqual(hold(1, true), [true, false], '频道被占用');
  hold(1, false);
  assert.deepEqual(hold(0, false), [false, false]);
  assert.deepEqual(hold(1, true), [false, true]);
  g.players[1].cmd.buttons |= Btn.Drop; g.run(0.05); g.players[1].cmd.buttons = Btn.Use; g.run(0.1);
  assert.equal(g.state(1).holding, 0); assert.equal(g.isOn(12), false);
  assert.deepEqual(hold(0, true), [true, false]);
  for (let i = 0; i < 40; i++) g.room.tick(); // 收不到指令
  assert.equal(g.isOn(11), false);
});

test('语音协商消息只转给指定的人', () => {
  const g = setup(3), got: unknown[][] = [[], [], []];
  g.players.forEach((p, i) => { p.ws.send = ((d: string) => { const m = JSON.parse(d) as ServerMsg; if (m.t === 'rtc') got[i].push([m.from, m.data]); }) as never; });
  g.room.receive(1, g.players[0].ws, { t: 'rtc', to: 3, data: { nonce: 5 } });
  g.room.receive(1, g.players[0].ws, { t: 'rtc', to: 99, data: {} });
  assert.deepEqual(got, [[], [], [[1, { nonce: 5 }]]]);
});

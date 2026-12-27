import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { WebSocket } from 'ws';
import { Room } from '../server/room.ts';
import { propSpawns } from '../shared/world/map.ts';
import { SITE } from '../shared/levels/fog-glass/layout.ts';
import { environmentAt, GROUND } from '../shared/world/terrain.ts';
import type { ServerMsg } from '../shared/protocol.ts';
import { Btn, type Command, type PlayerState, RADIUS } from '../shared/player/sim.ts';

type Snap = Extract<ServerMsg, { t: 's' }>;
/** 用假连接驱动真实的 Room，逐 tick 前进 */
function setup(count: number) {
  const room = new Room('TEST');
  const players = Array.from({ length: count }, (_, i) => {
    const p = { id: 0, seq: 0, snap: null as Snap | null, cmd: { buttons: 0, mx: 0, mz: 0, yaw: 0, pitch: 0 } as Omit<Command, 'seq'>, ws: null as unknown as WebSocket };
    p.ws = { OPEN: 1, readyState: 1, close() {}, send: (d: string) => { const m = JSON.parse(d) as ServerMsg; if (m.t === 's') p.snap = m; } } as unknown as WebSocket;
    p.id = room.join(p.ws, `P${i}`, null)!;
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
  live.forEach((b) => environmentAt(b.x).id === 'levels' || assert.ok(b.y > -0.7 && b.y < 8 && Math.hypot(b.x, b.z) < 90, JSON.stringify(b)));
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

type Live = { x: number; y: number; z: number; r: number; vx: number; vy: number; vz: number; holder: number; asleep: boolean };
const liveProps = (g: ReturnType<typeof setup>) => (g.room as unknown as { props: Live[] }).props;
const still = { vx: 0, vy: 0, vz: 0, asleep: false };

test('物品互相碰撞：滚动的球撞开静止的球；叠在一起的会分开并静止', () => {
  const g = setup(1), [a, b] = liveProps(g);
  Object.assign(g.state(0), { x: 0, z: 0 });
  Object.assign(a, still, { x: 4, y: GROUND + a.r, z: 14, vx: 5 }); Object.assign(b, still, { x: 5.5, y: GROUND + b.r, z: 14 });
  for (let i = 0; i < 90; i++) { g.run(1 / 60); assert.ok(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) > a.r + b.r - 0.1, '穿过去了'); }
  assert.ok(b.x > 6 && a.x < b.x, JSON.stringify([a.x, b.x]));
  const tools = liveProps(g).slice(7, 13);
  for (const t of tools) Object.assign(t, still, { x: 5, y: GROUND + 0.5, z: 12 });
  g.run(4);
  tools.forEach((p, i) => tools.slice(i + 1).forEach((q) => assert.ok(Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z) > p.r + q.r - 0.01)));
  assert.ok(tools.every((p) => p.asleep), '应当静止下来');
});

test('手里的球会撞开地上的球，自己不受影响', () => {
  const g = setup(1); face(g, 0, 4); g.tap(0, Btn.Use);
  const s = g.state(0), b = liveProps(g)[5];
  Object.assign(s, { x: 5, y: GROUND, z: 14 }); Object.assign(b, still, { x: 5, y: GROUND + b.r, z: 12 });
  g.players[0].cmd = { buttons: 0, mx: 0, mz: 1, yaw: 0, pitch: 0 }; g.run(1);
  assert.equal(s.holding, -4); assert.ok(b.z < 11.5, `没撞开：${b.z}`);
});

test('球在空地上一推就走，顶着墙就挡住人；中间隔着另一个球也一样', () => {
  for (const count of [1, 2]) {
    const g = setup(1), s = g.state(0), balls = liveProps(g).slice(3, 3 + count);
    Object.assign(s, { x: 0, y: GROUND, z: -12 });
    // 红色高台的南面在 z = -16
    let z = -16;
    for (const b of balls) { Object.assign(b, still, { x: 0, y: GROUND + b.r, z: z + b.r }); z += b.r * 2; }
    g.players[0].cmd = { buttons: Btn.Run, mx: 0, mz: 1, yaw: 0, pitch: 0 }; g.run(2);
    assert.ok(s.z > z + RADIUS - 0.08, `${count} 个球没挡住：${s.z}`);
    assert.ok(balls.every((b) => b.z - b.r > -16.02), '球被挤进墙里');
  }
  const g = setup(1), s = g.state(0), b = liveProps(g)[3];
  Object.assign(s, { x: 5, y: GROUND, z: 16 }); Object.assign(b, still, { x: 5, y: GROUND + b.r, z: 15 });
  g.players[0].cmd = { buttons: 0, mx: 0, mz: 1, yaw: 0, pitch: 0 }; g.run(1.5);
  assert.ok(s.z < 13.3 && b.z < s.z, `空地上被球挡住了：${s.z} ${b.z}`);
});

test('跳到球上能站住；落在头上的球会滚下去', () => {
  const g = setup(1), s = g.state(0), b = liveProps(g)[3];
  Object.assign(b, still, { x: 5, y: GROUND + b.r, z: 14 });
  Object.assign(s, { x: 5, y: GROUND + 1.5, z: 14, grounded: false }); g.run(1);
  assert.ok(s.grounded && Math.abs(s.y - (b.y + b.r)) < 0.02, `脚底 ${s.y}`);
  Object.assign(s, { x: 5, y: GROUND, z: 11 });
  Object.assign(b, still, { x: 5.05, y: GROUND + 3, z: 11 }); g.run(3);
  assert.ok(b.y < GROUND + b.r + 0.05 && Math.hypot(b.x - s.x, b.z - s.z) > b.r + RADIUS - 0.02, JSON.stringify(b));
});

test('别人抱着的球会把人慢慢挤开', () => {
  const g = setup(2); face(g, 0, 4); g.tap(0, Btn.Use);
  Object.assign(g.state(0), { x: 5, y: GROUND, z: 14 }); Object.assign(g.state(1), { x: 5, y: GROUND, z: 13.3 });
  g.players[0].cmd = { buttons: 0, mx: 0, mz: 0, yaw: 0, pitch: 0 }; g.run(1);
  const b = liveProps(g)[3], s = g.state(1);
  assert.ok(Math.hypot(b.x - s.x, b.z - s.z) > b.r + RADIUS - 0.02);
  assert.equal(g.state(0).holding, -4);
});

const { x: X, z: Z } = SITE;
/** 0 号拿着东西站在第一关 A 房门外，正对门洞；门洞上沿离地 2.4 米 */
function atDoor(load: number, buttons = 0, offset = 0) {
  const g = setup(2), s = g.state(0);
  if (load > 0) { s.holding = load; g.state(1).held = 1; } else { s.holding = load; liveProps(g)[-load - 1].holder = 1; }
  Object.assign(s, { x: X - 3 + offset, y: GROUND, z: Z - 2.45 });
  g.players[0].cmd = { buttons, mx: 0, mz: 0, yaw: Math.PI, pitch: 0 }; g.run(0.5);
  return { g, s };
}

test('举着大球进不了门，放低就能进；小球和小件举着也能进', () => {
  const walk = (load: number, buttons: number, offset = 0) => {
    const { g, s } = atDoor(load, buttons, offset), b = liveProps(g)[-load - 1];
    g.players[0].cmd.mz = 1;
    for (let i = 0; i < 180; i++) {
      g.run(1 / 60);
      // 门楣：门所在的墙前后各 0.2 米，下沿离地 2.4 米
      const dz = Math.max(0, Math.abs(b.z - Z) - 0.2), dy = Math.max(0, GROUND + 2.4 - b.y);
      if (Math.abs(b.x - X + 3) < 0.9) assert.ok(Math.hypot(dz, dy) > b.r - 0.02, `物品 ${load} 嵌进门楣：${b.y - GROUND} ${b.z}`);
    }
    assert.equal(s.holding, load);
    return s.z;
  };
  for (const offset of [0, 0.3]) assert.ok(walk(-6, Btn.RaiseL, offset) < Z - 0.45, '举着大球不应穿过门楣');
  assert.ok(walk(-6, 0) > Z + 1.05, '抱在身前应能进门');
  assert.ok(walk(-6, 0, 0.45) > Z + 1.05, '蹭到门框应能顺着滑进去');
  for (const load of [-4, -8, -11]) assert.ok(walk(load, Btn.RaiseL) > Z + 1.05, `物品 ${load}`);
});

test('大球顶在门外后放低，不用后退就能进门；站在门洞里举不起来，也不会卡住', () => {
  const { g, s } = atDoor(-6, Btn.RaiseL), cmd = g.players[0].cmd;
  cmd.mz = 1; g.run(2); assert.ok(s.z < Z - 0.45);
  cmd.buttons = 0; g.run(2); assert.ok(s.z > Z + 1.05, `放低后没进去：${s.z}`);
  Object.assign(s, { x: X - 3, z: Z, vz: 0 }); cmd.mz = 0; cmd.buttons = Btn.RaiseL; g.run(1);
  const b = liveProps(g)[5];
  assert.ok(b.y + b.r < GROUND + 2.42 || Math.abs(b.z - Z) > 0.2, '球穿进了门楣');
  assert.ok(Math.abs(s.z - Z) < 0.3, '不应被弹开');
  cmd.mz = 1; cmd.buttons = 0; g.run(2); assert.ok(s.z > Z + 1.05, '出不来');
});

test('举着队友过不了门；抱着球走上楼梯不受影响，正对着墙会停下', () => {
  const a = atDoor(2); a.g.players[0].cmd.mz = 1; a.g.run(3);
  assert.ok(a.s.z < Z - 0.35, `队友穿过了门楣：${a.s.z}`); assert.equal(a.s.holding, 2);
  const { g, s } = atDoor(-6), cmd = g.players[0].cmd, b = liveProps(g)[5];
  Object.assign(s, { x: 7.5, y: GROUND, z: -8 }); Object.assign(cmd, { yaw: -Math.PI / 2, mz: 1 }); g.run(4.5);
  assert.ok(s.y > GROUND + 1.9, `没走上楼梯：${s.x} ${s.y}`);
  Object.assign(s, { x: 0, y: GROUND, z: -13 }); cmd.yaw = 0; g.run(3); // 红色高台的南面在 z = -16
  assert.ok(b.z - b.r > -16.02 && s.z > -16 + b.r * 2 && s.z < -14, JSON.stringify([s.z, b.z]));
});

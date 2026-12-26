// 染色棚：蘸颜料、给别人的三个球分别上色。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { WebSocket } from 'ws';
import { Room } from '../server/room.ts';
import type { ServerMsg } from '../shared/protocol.ts';
import { ballAt } from '../shared/player/paint.ts';
import { Btn, type Command, eyeHeight, type PlayerState } from '../shared/player/sim.ts';
import { solidsNear, propSpawns } from '../shared/world/map.ts';
import { probe } from '../shared/world/solid.ts';
import { DYES, startingLook } from '../shared/world/dyes.ts';
import { BOOTH_LAMP, MIRROR, TRAY, WELLS } from '../shared/world/dye-booth.ts';
import { GROUND, terrainHeight } from '../shared/world/terrain.ts';

const BRUSH = propSpawns.findIndex((p) => p.kind === 'brush') + 1;
type Point = { x: number; y: number; z: number };

function setup(count: number) {
  const room = new Room('TEST'), logs: ServerMsg[][] = [];
  const ps = Array.from({ length: count }, (_, i) => {
    const log: ServerMsg[] = logs[i] = [], ws = { OPEN: 1, readyState: 1, close() {}, send: (d: string) => log.push(JSON.parse(d)) } as unknown as WebSocket;
    return { ws, id: room.join(ws, `P${i}`, null)!, seq: 0, cmd: { buttons: 0, mx: 0, mz: 0, yaw: 0, pitch: 0 } as Omit<Command, 'seq'> };
  });
  const state = (i: number) => (room as unknown as { world: Map<number, PlayerState> }).world.get(ps[i].id)!;
  const run = (ticks: number) => {
    for (let t = 0; t < ticks; t++) {
      for (const p of ps) room.receive(p.id, p.ws, { t: 'c', c: [[++p.seq, p.cmd.buttons, p.cmd.mx, p.cmd.mz, p.cmd.yaw, p.cmd.pitch]] });
      room.tick();
    }
  };
  const put = (i: number, x: number, z: number, y = GROUND + 0.1) => { Object.assign(state(i), { x, y, z, vx: 0, vy: 0, vz: 0 }); run(10); };
  const click = (i: number, at: Point) => {
    const s = state(i), x = at.x - s.x, y = at.y - s.y - eyeHeight(s.h), z = at.z - s.z;
    Object.assign(ps[i].cmd, { yaw: Math.atan2(-x, -z), pitch: Math.atan2(y, Math.hypot(x, z)) });
    run(6); ps[i].cmd.buttons = Btn.Use; run(4); ps[i].cmd.buttons = 0; run(6);
  };
  const last = <T extends ServerMsg['t']>(t: T, i = 0) => logs[i].findLast((m) => m.t === t) as Extract<ServerMsg, { t: T }>;
  const dye = () => last('s').b[BRUSH - 1][6], look = (i: number) => last('roster').players.find((p) => p.id === ps[i].id)!.look;
  const props = () => last('s').b;
  return { ps, state, run, put, click, dye, look, props };
}
const well = (n: number): Point => ({ x: TRAY.x + WELLS[n - 1].x, y: TRAY.y + Math.sin(TRAY.tilt) * WELLS[n - 1].up, z: TRAY.z + Math.cos(TRAY.tilt) * WELLS[n - 1].up });
/** 走到台子前拿起第一支笔 */
function pickUp(g: ReturnType<typeof setup>) {
  const b = propSpawns[BRUSH - 1];
  g.put(0, b.x, BOOTH_LAMP.z + 0.4);
  g.click(0, { x: b.x, y: b.y!, z: b.z });
  assert.equal(g.state(0).holding, -BRUSH);
}

test('30 种颜料：10 种纯色、10 种渐变、10 种印花；12 个人开始时各不相同', () => {
  assert.deepEqual([0, 10, 20].map((n) => DYES.slice(n, n + 10).filter((d) => (n === 20 ? d.print : !d.print && (n ? d.colors.length > 1 : d.colors.length === 1))).length), [10, 10, 10]);
  assert.equal(DYES.length, 30);
  assert.equal(new Set(DYES.map((d) => JSON.stringify(d))).size, 30);
  assert.equal(new Set(Array.from({ length: 12 }, (_, i) => startingLook(i).join())).size, 12);
});

test('棚子建在平地上，颜料笔稳稳放在台面上，掉不下来', () => {
  for (const x of [-2, 2]) for (const z of [-1.6, 1.6]) assert.ok(Math.abs(terrainHeight(TRAY.x + x, BOOTH_LAMP.z + z) - GROUND) < 0.05);
  const g = setup(1);
  g.run(180);
  propSpawns.forEach((s, i) => {
    if (s.kind !== 'brush') return;
    const [, x, y, z] = g.props()[i];
    assert.ok(Math.hypot(x - s.x, y - s.y!, z - s.z) < 0.03, `第 ${i + 1} 件物品挪动了`);
  });
});

test('站在台子前，30 格颜料都蘸得到', () => {
  const g = setup(1); pickUp(g);
  assert.equal(g.dye(), 0);
  g.put(0, TRAY.x, BOOTH_LAMP.z + 0.35);
  for (let n = 1; n <= DYES.length; n++) { g.click(0, well(n)); assert.equal(g.dye(), n); }
  // 棚子外面隔着后墙够不着
  g.put(0, TRAY.x, BOOTH_LAMP.z + 2, GROUND);
  g.click(0, well(5));
  assert.equal(g.dye(), DYES.length);
});

test('三个球分开上色；站、蹲、坐都点得准；没蘸颜料不上色', () => {
  const g = setup(2); pickUp(g);
  // 从侧面涂：蹲着和坐着时头往前探，从正面俯视会挡住胸口
  const meet = () => { g.put(0, 1.1, 1.9, GROUND + 0.15); g.put(1, 0, 1.9, GROUND + 0.15); g.ps[1].cmd.yaw = Math.PI; g.run(30); };
  const ball = (part: number) => ballAt({ ...g.state(1), yaw: g.ps[1].cmd.yaw }, part);
  const start = g.look(1);
  meet(); g.click(0, ball(0));
  assert.deepEqual(g.look(1), start, '干净的笔不该改变颜色');
  for (const [turn, pose] of [0, Btn.Crouch, Btn.Sit].entries()) {
    const want = [...g.look(1)];
    for (const part of [0, 1, 2]) {
      const n = 11 + turn * 3 + part;
      g.ps[1].cmd.buttons = 0; g.put(0, TRAY.x, BOOTH_LAMP.z + 0.35); g.click(0, well(n));
      g.ps[1].cmd.buttons = pose; meet(); g.click(0, ball(part));
      want[part] = n;
      assert.deepEqual(g.look(1), want, `姿势 ${turn}，第 ${part} 个球`);
    }
  }
  assert.deepEqual(g.look(0), startingLook(0), '自己的颜色不变');
  // 正面俯视蹲着的人，胸口被头挡住，涂到的是头
  g.put(0, 0, 3, GROUND + 0.15); g.ps[1].cmd.buttons = Btn.Crouch; g.put(1, 0, 1.9, GROUND + 0.15); g.run(30);
  const head = g.look(1)[0];
  g.put(0, TRAY.x, BOOTH_LAMP.z + 0.35); g.click(0, well(30));
  g.put(0, 0, 3, GROUND + 0.15); g.put(1, 0, 1.9, GROUND + 0.15); g.ps[1].cmd.yaw = Math.PI; g.run(30); g.click(0, ball(1));
  assert.notEqual(head, 30); assert.equal(g.look(1)[0], 30);
});

test('太远涂不到', () => {
  const g = setup(2); pickUp(g);
  g.put(0, TRAY.x, BOOTH_LAMP.z + 0.35); g.click(0, well(21));
  const before = g.look(1);
  g.put(0, 0, 3, GROUND + 0.15); g.put(1, 0, 0, GROUND + 0.15);
  g.click(0, ballAt({ ...g.state(1), yaw: 0 }, 0));
  assert.deepEqual(g.look(1), before);
});

test('镜子是实心的，走不进去；镜前有地方站，从脚到头都照得到', () => {
  const g = setup(1);
  g.put(0, MIRROR.x + 1, MIRROR.z);
  Object.assign(g.ps[0].cmd, { yaw: Math.PI / 2, mz: 1 }); g.run(120);
  const s = g.state(0);
  assert.ok(Math.abs(s.x - MIRROR.x - 0.25) < 0.02, `停在 ${s.x - MIRROR.x}`);
  // 站在 1 米外：看脚和头顶的视线都落在镜面内
  const eye = GROUND + 0.1 + eyeHeight(1.5);
  for (const y of [GROUND + 0.1, GROUND + 0.1 + 1.5]) assert.ok(Math.abs((eye + y) / 2 - MIRROR.y) < MIRROR.h / 2);
});

test('颜料盘前的地面站得住人，头顶不碰棚顶', () => {
  const x = TRAY.x, z = BOOTH_LAMP.z;
  for (const s of solidsNear(x, z)) if (probe(s, x, z).dist < 0) assert.ok(s.y1 <= GROUND + 0.1 || s.y0 >= GROUND + 3.2); // 举着队友也站得直
});

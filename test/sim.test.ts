import assert from 'node:assert/strict';
import { test } from 'node:test';
import { solids } from '../shared/world/map.ts';
import { GROUND, terrainHeight, arrival, environments } from '../shared/world/terrain.ts';
import { Btn, type Command, CROUCH_H, carryRiders, createState, isSwimming, type PlayerState, RADIUS, STAND_H, stepPlayer, TICK } from '../shared/player/sim.ts';

const put = (id: number, x: number, y: number, z: number) => Object.assign(createState(id), { x, y, z });
const world = (...ps: PlayerState[]) => new Map(ps.map((p) => [p.id, p]));
/** 与服务器 Room.step 相同：移动并带动头顶的人。yaw=0 朝 -Z。 */
function run(p: PlayerState, w: Map<number, PlayerState>, seconds: number, cmd: Partial<Command> = {}, each?: () => void) {
  for (let i = 0; i < seconds * TICK; i++) {
    const { x, y, z, h } = p;
    stepPlayer(p, { seq: i, buttons: 0, mx: 0, mz: 0, yaw: 0, pitch: 0, ...cmd }, w);
    carryRiders(p, p.x - x, p.y + p.h - y - h, p.z - z, w);
    each?.();
  }
}
const near = (a: number, b: number, eps = 0.02) => assert.ok(Math.abs(a - b) < eps, `${a} ≉ ${b}`);
const EAST = -Math.PI / 2, { grid } = environments[0];

test('走、跑速度，斜向不加速', () => {
  for (const [buttons, mx, v] of [[0, 0, 2], [Btn.Run, 0, 3.5], [Btn.Run, 1, 3.5], [Btn.Crouch, 0, 1], [Btn.Crouch | Btn.Run, 0, 2.5]] as const) {
    const p = put(1, 5, GROUND, 12);
    run(p, world(p), 1, { mz: 1, mx, buttons });
    near(Math.hypot(p.vx, p.vz), v);
  }
});

test('跳跃高度约 1m；按住不会连跳', () => {
  const p = put(1, 5, GROUND, 14);
  let top = 0, jumps = 0, was = true;
  run(p, world(p), 2, { buttons: Btn.Jump }, () => { top = Math.max(top, p.y); if (was && !p.grounded) jumps++; was = p.grounded; });
  near(top - GROUND, 1.03, 0.06);
  assert.equal(jumps, 1);
  near(p.y, GROUND);
});

test('走上楼梯、过桥、走下坡道，全程贴地', () => {
  const p = put(1, 8.5, GROUND, -8), w = world(p);
  let air = 0;
  const count = () => { if (!p.grounded) air++; };
  run(p, w, 4.1, { mz: 1, yaw: EAST }, count);
  near(p.y, GROUND + 2);
  run(p, w, 8, { mz: 1, yaw: Math.PI }, count);
  near(p.y, GROUND + 2);
  run(p, w, 5, { mz: 1, yaw: -EAST }, count);
  near(p.y, GROUND);
  assert.equal(air, 0);
});

test('墙挡得住奔跑', () => {
  const p = put(1, 0, GROUND, -12);
  run(p, world(p), 2, { mz: 1, buttons: Btn.Run });
  near(p.z, -16 + RADIUS);
});

test('隧道必须蹲着进，且在里面站不起来', () => {
  const p = put(1, -6.5, GROUND, -6), w = world(p);
  run(p, w, 1, { mz: 1, yaw: -EAST });
  near(p.x, -8 + RADIUS);
  run(p, w, 2, { mz: 1, yaw: -EAST, buttons: Btn.Crouch });
  assert.ok(p.x < -9);
  run(p, w, 1);
  near(p.h, 1.25);
  run(p, w, 8, { mz: 1, yaw: -EAST });
  assert.ok(p.x < -16.3);
  near(p.h, STAND_H);
});

test('红色高台：单人上不去，踩着同伴可以', () => {
  const solo = put(1, 0, GROUND, -15.65);
  for (let i = 0; i < 5; i++) { run(solo, world(solo), 0.5, { mz: 1, buttons: Btn.Jump }); run(solo, world(solo), 0.5, { mz: 1 }); }
  near(solo.y, GROUND);

  const base = put(1, 0, GROUND, -15.65), top = put(2, 0, GROUND, -15.0), w = world(base, top);
  run(base, w, 0.5, { buttons: Btn.Crouch });
  near(base.h, CROUCH_H);
  run(top, w, 0.32, { buttons: Btn.Jump });
  run(top, w, 0.35, { mz: 1, buttons: Btn.Jump });
  run(top, w, 0.5);
  assert.equal(top.ride, 1, '应踩在同伴头上');
  run(base, w, 0.5);                      // 同伴站起
  run(top, w, 0.1);
  near(top.y, GROUND + STAND_H);
  run(top, w, 1.2, { mz: 1, buttons: Btn.Jump });
  near(top.y, GROUND + 2.6);
});

test('头上的人跟着走，也跟着跳', () => {
  const a = put(1, 5, GROUND, 14), b = put(2, 5, GROUND + STAND_H, 14), c = put(3, 5, GROUND + STAND_H * 2, 14), w = world(a, b, c);
  run(b, w, 0.05); run(c, w, 0.05);
  assert.deepEqual([b.ride, c.ride], [1, 2]);
  let top = 0;
  for (let i = 0; i < 180; i++) {
    run(a, w, 1 / TICK, { mz: 1, buttons: i > 60 ? Btn.Jump : 0 });
    run(b, w, 1 / TICK); run(c, w, 1 / TICK);
    top = Math.max(top, c.y);
  }
  assert.deepEqual([b.ride, c.ride], [1, 2]);
  assert.ok(a.z < 9);
  near(c.x, a.x); near(c.z, a.z); near(c.y, a.y + STAND_H * 2);
  assert.ok(top > GROUND + STAND_H * 2 + 0.85);
});

test('玩家互相阻挡但能挤过去，重叠会分开', () => {
  const a = put(1, 5, GROUND, 14), b = put(2, 5, GROUND, 14), w = world(a, b);
  run(a, w, 1);
  assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > RADIUS * 2 - 0.05);
});

test('地形坡度都走得动；深水里浮着游，游不出边界', () => {
  let steep = 0;
  for (let j = 0; j < grid.n - 1; j++) for (let i = 0; i < grid.n - 1; i++) {
    if (grid.get(i, j) < -1.6) continue;
    steep = Math.max(steep, Math.abs(grid.get(i + 1, j) - grid.get(i, j)) / grid.cell, Math.abs(grid.get(i, j + 1) - grid.get(i, j)) / grid.cell);
  }
  assert.ok(steep < 1, `最陡 ${steep}`);
  const p = put(1, 60, terrainHeight(60, 0), 0);
  run(p, world(p), 40, { mz: 1, yaw: EAST }, () => assert.ok(Math.abs(p.x) < grid.half - 5 && p.y > -1));
  assert.ok(isSwimming(p));
  run(p, world(p), 40, { mz: 1, yaw: -EAST, buttons: Btn.Run });
  assert.ok(!isSwimming(p) && p.y > 0.5, '应能游回岸上');
  assert.ok(solids.length > 50);
});

test('随机输入长时间运行不会卡进地里或产生 NaN', () => {
  const ps = Array.from({ length: 12 }, (_, i) => createState(i + 1)), w = world(...ps);
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 400; i++) for (const p of ps) {
    run(p, w, 0.15, { mx: Math.round(rnd() * 2 - 1), mz: 1, yaw: rnd() * 6.28, buttons: Math.floor(rnd() * 16) });
    assert.ok(Number.isFinite(p.x + p.y + p.z + p.vx + p.vz));
    assert.ok(p.y > terrainHeight(p.x, p.z) - 0.05, '陷入地面');
  }
});

test('摔落超过 4m 会晕坐 2.75 秒，跳跃和小落差不会', () => {
  const p = put(1, 5, GROUND + 3.8, 14), w = world(p);
  Object.assign(p, { grounded: false, airTop: p.y });
  run(p, w, 1.5); assert.equal(p.daze, 0);
  Object.assign(p, { y: GROUND + 4.5, grounded: false, airTop: GROUND + 4.5 });
  run(p, w, 1.05); assert.ok(p.daze > 2);
  const x = p.z;
  run(p, w, 1.5, { mz: 1, buttons: Btn.Jump }); near(p.z, x); near(p.h, 1.05);
  run(p, w, 2, { mz: 1 }); assert.ok(p.z < x - 1);
});

test('往同伴头上跳时，不会把蹲着的同伴挤开', () => {
  const base = put(1, 5, GROUND, 13.35), top = put(2, 5, GROUND, 14), w = world(base, top);
  run(base, w, 0.5, { buttons: Btn.Crouch });
  const z = base.z;
  for (let i = 0; i < 70; i++) {
    run(top, w, 1 / TICK, { buttons: Btn.Jump, mz: i > 16 && top.z - base.z > 0.2 ? 1 : 0 });
    run(base, w, 1 / TICK, { buttons: Btn.Crouch });
  }
  near(base.z, z, 0.05);
  assert.equal(top.ride, 1);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as P from '../client/src/player/poses.ts';

const gaits = [[2, 0, 1, 0], [3.5, 0, 1, 0], [1.2, 0, 1, 0], [2, 1, 0, 0], [3.5, -1, 0, 0], [2, 0, -1, 0], [3.5, Math.SQRT1_2, Math.SQRT1_2, 0], [1, 0, 1, 1], [2.5, 0, 1, 1], [2.7, 0.6, -0.8, 0.5]]
  .map(([speed, fx, fz, crouch]) => ({ speed, fx, fz, crouch }));

test('走路时着地的脚不打滑，任何方向和速度都一样', () => {
  for (const g of gaits) {
    const dt = 0.002, T = P.period(g);
    let planted = 0;
    for (let p = 0.12; p < 0.32; p += 0.02) { // 左脚此时着地
      const a = P.walk(g, p, true), b = P.walk(g, p + dt / T, true), [x, y, z] = [P.FOOT[0], P.FOOT[0] + 1, P.FOOT[0] + 2];
      if (a[y] > 0.5) continue;
      planted++;
      assert.ok(Math.hypot((b[x] - a[x]) / dt + g.fx * g.speed * 100, (b[z] - a[z]) / dt + g.fz * g.speed * 100) < 1, JSON.stringify({ g, p }));
    }
    assert.ok(planted > 5, JSON.stringify(g));
  }
});

test('循环动作首尾相接，没有突跳', () => {
  const loops: [string, number, (t: number) => P.Pose][] = [
    ['站', 1, (t) => P.idle(t)], ['蹲', 1, (t) => P.crouchIdle(t)],
    ...gaits.map((g): [string, number, (t: number) => P.Pose] => [JSON.stringify(g), 1, (t) => P.walk(g, t % 1, true)]),
    ['摔晕', 2.75, P.dazed], ['踢', P.KICK, (t) => P.kick(t, 0)],
  ];
  for (const [name, length, f] of loops) {
    const n = 2000, wraps = length === 1;
    for (let i = 0; i < (wraps ? n + 1 : n); i++) {
      const a = f(i / n * length), b = f((i + 1) / n * length);
      a.forEach((x, k) => { assert.ok(Number.isFinite(x)); assert.ok(Math.abs(b[k] - x) < 4, `${name} 在 ${i / n} 处关节 ${k} 跳了 ${(b[k] - x).toFixed(1)}`); });
    }
  }
});

test('脚不会插进地里，头顶不超过碰撞体', () => {
  for (let i = 0; i < 100; i++) for (const pose of [P.idle(i / 100), P.crouchIdle(i / 100), ...gaits.map((g) => P.walk(g, i / 100, true))]) {
    for (const f of P.FOOT) assert.ok(pose[f + 1] >= -0.01);
    assert.ok(pose[P.HEAD + 1] + 16 < 154);
  }
});

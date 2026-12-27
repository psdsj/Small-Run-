import assert from 'node:assert/strict';
import { test } from 'node:test';
import { levels } from '../shared/levels/index.ts';
import { levelWidth } from '../shared/levels/sites.ts';
import { spawnPoint } from '../shared/world/island.ts';
import { solids, solidsNear } from '../shared/world/map.ts';
import { probe } from '../shared/world/solid.ts';
import { terrainHeight, arrival, environmentAt, environments, levelArrival, levelSite, riverX, SPACING, STONES } from '../shared/world/terrain.ts';
import { Btn, type Command, createState, type PlayerState, stepPlayer, TICK } from '../shared/player/sim.ts';

const [, mountain, valley, flat] = environments;
const at = (x: number, z: number) => Object.assign(createState(1), { x, y: terrainHeight(x, z), z, airTop: terrainHeight(x, z) });
const step = (p: PlayerState, cmd: Partial<Command>) => stepPlayer(p, { seq: 0, buttons: 0, mx: 0, mz: 1, yaw: 0, pitch: 0, ...cmd }, new Map());
/** 朝目标走，返回是否在限时内走到 */
function walk(p: PlayerState, x: number, z: number, seconds: number, buttons = 0, each?: () => void) {
  for (let i = 0; i < seconds * TICK; i++) {
    if (Math.hypot(x - p.x, z - p.z) < 0.6) return true;
    step(p, { yaw: Math.atan2(p.x - x, p.z - z), buttons });
    each?.();
  }
  return false;
}

test('出生点在小岛；到达每个环境时都站在平地上，且没有卡在树或石头里', () => {
  assert.equal(environmentAt(spawnPoint(3).x).id, 'island');
  for (const [i, e] of environments.entries()) for (let id = 1; id <= 12; id++) {
    if (!i) continue;
    const p = Object.assign(createState(id), arrival(i, id)), { x, y, z } = p;
    assert.equal(environmentAt(x), e);
    for (let t = 0; t < TICK; t++) step(p, { mz: 0 });
    assert.ok(Math.hypot(p.x - x, p.y - y, p.z - z) < 0.1, `${e.name} ${id}：${JSON.stringify([x, y, z, p.x, p.y, p.z])}`);
  }
});

test('山川与河谷的小路能一直走到观景台，中途不会摔晕或落水', () => {
  for (const e of [mountain, valley]) {
    const p = at(e.x + e.path[0][0], e.path[0][1]);
    for (const [x, z] of e.path.slice(1)) assert.ok(walk(p, e.x + x, z, 12, Btn.Run, () => assert.ok(!p.daze && p.y > 0.3)), `${e.name}：卡在 ${p.x - e.x}, ${p.z}，要去 ${x}, ${z}`);
    assert.ok(p.y > 20, `${e.name} 观景台高 ${p.y}`);
  }
});

test('陡崖走不上去，连跳也不行', () => {
  let tried = 0;
  for (const e of [mountain, valley]) for (let z = -120; z <= 120; z += 6) for (let x = -120; x <= 120; x += 6) {
    const gx = (e.grid.at(x + 3, z) - e.grid.at(x - 3, z)) / 6, gz = (e.grid.at(x, z + 3) - e.grid.at(x, z - 3)) / 6, g = Math.hypot(gx, gz);
    if (g < 1.9 || solidsNear(e.x + x, z).length) continue;
    // 从崖脚正对着崖面跑跳 3 秒
    const p = at(e.x + x, z), from = p.y;
    for (let t = 0; t < 3 * TICK; t++) step(p, { yaw: Math.atan2(-gx, -gz), buttons: Btn.Run | (t % 20 < 10 ? Btn.Jump : 0) });
    assert.ok(p.y < from + 1.6, `${e.name} ${x},${z} 坡度 ${g.toFixed(1)}：爬高了 ${(p.y - from).toFixed(2)} m`);
    tried++;
  }
  assert.ok(tried > 20, `只找到 ${tried} 处陡崖`);
});

test('走不出边界，也到不了别的环境', () => {
  for (const e of [mountain, valley, flat]) for (const [mx, mz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const p = at(e.x + mx * e.edge, mz * e.edge);
    for (let t = 0; t < 2 * TICK; t++) step(p, { mx, mz: -mz, buttons: Btn.Run });
    assert.ok(Math.abs(p.x - e.x) <= e.edge && Math.abs(p.z) <= e.edge);
  }
  assert.ok(SPACING > 2 * environments[1].grid.half);
});

test('跑着就能从踏脚石上过河，不下水', () => {
  const p = at(valley.x + riverX(STONES) - 14, STONES), goal = valley.x + riverX(STONES) + 14;
  let lowest = Infinity;
  const stones = Array.from({ length: 15 }, (_, i) => [valley.x + riverX(STONES) + (i - 7) * 1.75, STONES + Math.sin((i - 7) * 2.1) * 0.4]);
  for (const [x, z] of [...stones, [goal, STONES]]) assert.ok(walk(p, x, z, 5, Btn.Run, () => { lowest = Math.min(lowest, p.y); }), `停在 ${p.x - valley.x - riverX(STONES)}, ${p.z}`);
  assert.ok(lowest > -0.1, `最低到过 ${lowest}`);
});

test('关卡场地：每一关都在自己的占地里、在门线以南，没有别的东西；到达的地方是空地', () => {
  const mine = new Set(levels.flatMap((l) => l.solids));
  for (const l of levels) {
    const { x, z } = levelSite(l.id), half = levelWidth(l.id) / 2;
    for (const s of l.solids) {
      const ex = Math.abs(s.cos) * s.hx + Math.abs(s.sin) * s.hz, ez = Math.abs(s.sin) * s.hx + Math.abs(s.cos) * s.hz;
      assert.ok(Math.abs(s.x - x) + ex <= half && s.z - ez > z - 1, `${l.id} 超出占地：${s.x - x} ${s.z - z}`);
      assert.ok(s.z + ez < flat.edge, `${l.id} 太深`);
    }
    for (const p of l.props) assert.ok(Math.abs(p.x - x) < half && p.z > z, `${l.id} 的 ${p.kind}`);
  }
  for (const s of solids) if (environmentAt(s.x) === flat) assert.ok(mine.has(s), `多出来的东西：${s.x} ${s.z}`);
  for (let id = 1; id <= 12; id++) { const p = arrival(environments.indexOf(flat), id); assert.equal(solidsNear(p.x, p.z).length, 0); }
  for (const l of levels) for (let id = 1; id <= 12; id++) { const p = levelArrival(l.id, id); assert.equal(environmentAt(p.x), flat); assert.ok(solidsNear(p.x, p.z).every((s) => probe(s, p.x, p.z).dist > 1), `${l.id} 门前不空`); }
});

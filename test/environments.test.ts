import assert from 'node:assert/strict';
import { test } from 'node:test';
import { levels } from '../shared/levels/index.ts';
import { levelWidth } from '../shared/levels/sites.ts';
import { spawnPoint } from '../shared/world/island.ts';
import { solids, solidsNear } from '../shared/world/map.ts';
import { probe } from '../shared/world/solid.ts';
import { terrainHeight, arrival, environmentAt, environments, levelArrival, levelSite, SPACING } from '../shared/world/terrain.ts';
import { Btn, type Command, createState, type PlayerState, stepPlayer, TICK } from '../shared/player/sim.ts';

const flat = environments.find((e) => e.id === 'levels')!;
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

test('走不出边界，也到不了别的环境', () => {
  for (const e of [flat]) for (const [mx, mz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const p = at(e.x + mx * e.edge, mz * e.edge);
    for (let t = 0; t < 2 * TICK; t++) step(p, { mx, mz: -mz, buttons: Btn.Run });
    assert.ok(Math.abs(p.x - e.x) <= e.edge && Math.abs(p.z) <= e.edge);
  }
  for (const e of environments) assert.ok(SPACING > 2 * e.grid.half);
  for (const e of environments) for (const o of environments) assert.ok(e === o || Math.abs(e.x - o.x) >= SPACING);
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

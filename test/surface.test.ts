import assert from 'node:assert/strict';
import { test } from 'node:test';
import { surfaceAt, treesNear } from '../client/src/env/surface.ts';
import { levelSite, environments, GROUND, riverX, SPACING, terrainHeight } from '../shared/world/terrain.ts';
import { solids } from '../shared/world/map.ts';
import { DEV_TOOLS } from '../shared/flags.ts';
import { testPaths } from '../shared/world/test-paths.ts';
import { probe } from '../shared/world/solid.ts';

const on = (x: number, z: number) => surfaceAt(x, terrainHeight(x, z), z);

test('人造的地面和关卡场地是石板', () => {
  assert.equal(surfaceAt(0, GROUND + 0.15, 0), 'floor', '出生点广场');
  assert.equal(surfaceAt(16.7, GROUND + 2, 0), 'floor', '桥面');
  const site = levelSite('fog-glass');
  assert.equal(on(site.x, site.z - 6), 'floor', '关卡门外的空地');
});

test('自然地面按画出来的样子分', () => {
  assert.equal(on(0, 20), 'grass', '小岛的草地');
  const shore = new Set<unknown>();
  for (let x = 56; x < 90; x += 0.5) shore.add(on(x, 0));
  assert.ok(shore.has('sand') && shore.has('water'), `小岛往海里走要经过沙滩和水：${[...shore]}`);
  const valley = environments.find((e) => e.id === 'valley')!;
  assert.equal(on(valley.x + riverX(116) + 20, 116), 'gravel', '河谷的小路');
  assert.equal(valley.x, SPACING * 2);
});

test('树下是落叶，岩石顶上是岩石', () => {
  const tree = solids.find((s) => s.tree && terrainHeight(s.x + 1, s.z) > 1.5 && treesNear(s.x, s.z, 30).size > 3)!;
  assert.ok(treesNear(tree.x, tree.z, 3).has(tree));
  assert.ok(['forest', 'gravel', 'rock'].includes(on(tree.x + 1, tree.z)!), '树根旁不是草地');
  const rock = solids.find((s) => s.rock)!;
  assert.equal(surfaceAt(rock.x, rock.y1, rock.z), 'rock');
});

test('试听用的路面：每种地面一条，踩上去各是各的，不压着别的东西；main 分支没有', () => {
  assert.equal(testPaths.length, DEV_TOOLS ? 7 : 0);
  assert.equal(new Set(testPaths.map((s) => s.ground)).size, testPaths.length);
  for (const s of testPaths) for (const dx of [-0.9, 0, 0.9]) for (const dz of [-3.4, 0, 3.4]) {
    const x = s.x + dx, z = s.z + dz;
    assert.equal(surfaceAt(x, s.y1, z), s.ground);
    assert.ok(terrainHeight(x, z) < s.y1, '被地形盖住');
    for (const o of solids) if (!testPaths.includes(o)) assert.ok(probe(o, x, z).dist > 0.3, `${s.ground} 挨着 ${o.x} ${o.z}`);
  }
});

test('踩在半空（队友头上、球上）不出声', () => {
  assert.equal(surfaceAt(0, GROUND + 3, 20), null);
});

// 小岛上不属于任何关卡的东西：出生点、广场一带的游乐设施，以及散落的球、手电和对讲机。
import { boothSolids, brushes } from './dye-booth.ts';
import { hallSolids } from './level-hall.ts';
import type { PropSpawn } from './props.ts';
import { PALETTE, type Solid, solid } from './solid.ts';
import { testPaths } from './test-paths.ts';
import { GROUND } from './terrain.ts';

const G = GROUND, { yellow: YELLOW, red: RED, blue: BLUE, teal: TEAL, white: WHITE } = PALETTE;
export const islandSolids: Solid[] = [];
const add = (...s: Parameters<typeof solid>) => { islandSolids.push(solid(...s)); };

// 出生点广场
add('cyl', 0, 0, G - 1, G + 0.15, 5, 5, WHITE);

// 楼梯 → 平台 → 桥 → 平台 → 坡道
for (let i = 0; i < 8; i++) add('box', 10 + i * 0.6, -8, G - 0.5, G + 0.25 * (i + 1), 0.3, 1.5, YELLOW);
add('box', 16.7, -8, G - 0.5, G + 2, 2, 2, YELLOW);
add('box', 16.7, 0, G + 1.7, G + 2, 0.8, 6, YELLOW);
add('box', 16.7, 8, G - 0.5, G + 2, 2, 2, YELLOW);
add('ramp', 11.7, 8, G, G + 2, 1.5, 3, YELLOW, -Math.PI / 2);

// 蹲行隧道
add('box', -12, -7.2, G - 0.5, G + 1.25, 4, 0.2, TEAL);
add('box', -12, -4.8, G - 0.5, G + 1.25, 4, 0.2, TEAL);
add('box', -12, -6, G + 1.25, G + 1.55, 4, 1.4, TEAL);

// 跳跃石柱
[0.5, 1, 1.5, 2, 2.5].forEach((h, i) => add('cyl', -9 - i * 2.1, 6 + Math.sin(i * 1.4) * 1.2, G - 0.5, G + h, 0.7, 0.7, BLUE));

// 叠罗汉高台：单人跳不上去，需要踩着同伴
add('box', 0, -18, G - 0.5, G + 2.6, 3, 2, RED);
add('cyl', 0, -18, G + 2.6, G + 5.6, 0.12, 0.12, WHITE);

// 远处地标拱门
for (const sx of [-1, 1]) add('box', -30 + sx * 3, -32, 0, 11, 0.9, 0.9, RED);
add('box', -30, -32, 11, 12.6, 3.9, 0.9, RED);

// 染色棚
islandSolids.push(...boothSolids);

// 关卡大厅
islandSolids.push(...hallSolids);

// 试听脚步声的路面，只在 dev 有
islandSolids.push(...testPaths);

export const islandProps: PropSpawn[] = [
  { kind: 'ball', x: -4, z: 9, r: 0.24, color: '#f2c14e' }, { kind: 'ball', x: -2.5, z: 10, r: 0.24, color: '#e4572e' }, { kind: 'ball', x: -1, z: 9.2, r: 0.24, color: '#3d6fb6' },
  { kind: 'ball', x: 6, z: 5, r: 0.36, color: '#f4efe6' }, { kind: 'ball', x: -7, z: -1.5, r: 0.36, color: '#2a9d8f' },
  { kind: 'ball', x: 3, z: 15, r: 0.62, color: '#e4572e' }, { kind: 'ball', x: 7, z: -15, r: 0.62, color: '#8d6cab' },
  { kind: 'torch', x: 1.6, z: 6.3, r: 0.12, color: '#f2c14e' }, { kind: 'torch', x: 2.6, z: 6, r: 0.12, color: '#e4572e' }, { kind: 'torch', x: 3.5, z: 5.5, r: 0.12, color: '#4ea5d9' },
  { kind: 'radio', x: -1.6, z: 6.3, r: 0.15, color: '#f2c14e' }, { kind: 'radio', x: -2.6, z: 6, r: 0.15, color: '#4ea5d9' }, { kind: 'radio', x: -3.5, z: 5.5, r: 0.15, color: '#e4572e' },
  ...brushes,
];

export function spawnPoint(id: number) {
  const a = id * 2.4; // 小岛广场
  return { x: Math.cos(a) * 3, y: G + 0.15, z: Math.sin(a) * 3 };
}

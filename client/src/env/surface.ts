// 脚下踩的是什么，决定脚步声和草的沙沙声。
// 自然地面按 ground.ts 画地表的同一套条件来分（小路、水边、坡度），改了那边的分界要同步改这里，否则看着是草、踩着是石子。
import { solidsNear } from '../../../shared/world/map.ts';
import { type Ground as Surface, probe, type Solid } from '../../../shared/world/solid.ts';
import { environmentAt, noise, pathDistance, WATER } from '../../../shared/world/terrain.ts';

export type { Surface };

const FOOT = 0.3;   // 脚离某个柱体的边不超过这么远，才可能踩在它上面
const NEAR = 0.35;  // 脚底与地面或顶面的高度差在这以内才算踩着；上台阶时画面上的高度会滞后一点
const LITTER = 2.5; // 离树干这么近，地上是落叶和枯枝

/** 半径 radius 米内的树 */
export function treesNear(x: number, z: number, radius: number) {
  const found = new Set<Solid>();
  // solidsNear 按 8 米一格粗筛，所以每 8 米查一次就不会漏
  for (let a = x - radius; ; a += 8) {
    for (let b = z - radius; ; b += 8) {
      for (const s of solidsNear(a, b)) if (s.tree && Math.hypot(s.x - x, s.z - z) < radius) found.add(s);
      if (b >= z + radius) break;
    }
    if (a >= x + radius) break;
  }
  return found;
}

/** 某处的自然地面，不管上面有没有建筑 */
export function terrainSurface(x: number, z: number): Surface {
  const e = environmentAt(x), { grid } = e, lx = x - e.x, h = grid.at(lx, z);
  if (e.id === 'levels') return 'floor';
  if (h < WATER - 0.03) return 'water';
  if (pathDistance(e, lx, z) + noise(lx / 2.5, z / 2.5) - 0.5 < 1.3) return 'gravel'; // 踩出来的路：土里嵌着碎石
  const up = 1 / Math.hypot((grid.at(lx + 1, z) - grid.at(lx - 1, z)) / 2, 1, (grid.at(lx, z + 1) - grid.at(lx, z - 1)) / 2);
  if (up < 0.73) return 'rock';
  // 水边：小岛是沙滩，别的环境默认是卵石滩
  // 海岸：沙滩，礁石顶上和崖顶是岩石
  if (e.id === 'coast') {
    if (h < 1.0) return 'sand';
    if (h > 2.6 && up < 0.93) return 'rock';
  }
  if (h < (e.id === 'island' ? 0.75 : 1.15)) return e.id === 'island' ? 'sand' : 'gravel';
  if (up < 0.83) return 'gravel'; // 坡上的碎石
  return treesNear(x, z, LITTER).size ? 'forest' : 'grass';
}

/** 脚底在 (x, y, z) 的人踩着什么。踩在队友头上、球上，或者悬空时为 null */
export function surfaceAt(x: number, y: number, z: number): Surface | null {
  const e = environmentAt(x), ground = Math.abs(e.grid.at(x - e.x, z) - y);
  let top = Infinity, near = Infinity, on: Surface = 'floor';
  for (const s of solidsNear(x, z)) {
    if (s.tree) continue;
    const c = probe(s, x, z), off = Math.abs(c.top - y);
    // 并排的两块一样高时，算脚更靠里的那一块
    if (c.dist < FOOT && (off < top - 0.01 || (off < top + 0.01 && c.dist < near))) { top = off; near = c.dist; on = s.ground ?? (s.rock ? 'rock' : 'floor'); }
  }
  if (Math.min(top, ground) > NEAR) return null;
  return top < ground ? on : terrainSurface(x, z);
}

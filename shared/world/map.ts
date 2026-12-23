// 整个世界：把小岛、各关卡和自然景物汇总起来，并提供碰撞、视线、隔音等查询。
// 加关卡不用改这里，见 shared/levels/index.ts。
import { levels } from '../levels/index.ts';
import { inZone, type Turnstile } from '../levels/level.ts';
import { islandProps, islandSolids } from './island.ts';
import { scatterNature } from './nature.ts';
import type { PropSpawn } from './props.ts';
import { probe, type Solid, solid } from './solid.ts';
import { terrainHeight } from './terrain.ts';

export const solids: Solid[] = [...islandSolids, ...levels.flatMap((l) => l.solids), ...scatterNature()];

/** 全部物品。线上用序号（从 1 开始）指代它们，所以两端的顺序必须一致。 */
export const propSpawns: PropSpawn[] = [...islandProps, ...levels.flatMap((l) => l.props)];

export const turnstiles: Turnstile[] = levels.flatMap((l) => l.turnstiles);
/** 只挡物品、不挡人的区域，也不能隔着它伸手抓东西 */
export const gates: Solid[] = turnstiles.map((t) => solid('box', t.x, t.z, t.y - 0.5, t.top, t.hx, t.hz, ''));
/** 所在的转门，不在则为 null。 */
export const turnstileAt = (x: number, y: number, z: number) =>
  turnstiles.find((t) => Math.abs(x - t.x) < t.hx && Math.abs(z - t.z) < t.hz && y > t.y - 0.5 && y < t.top) ?? null;

const rooms = levels.flatMap((l) => l.rooms);
/** 所在的隔音房间的编号，0 = 室外。不同的编号之间声音完全不通。 */
export const roomAt = (x: number, y: number, z: number) => rooms.findIndex((r) => inZone(r, x, y, z)) + 1;

const barriers = [...levels.flatMap((l) => l.walls), ...gates];
/** 线段是否穿过关卡的墙、玻璃或转门（精确求交，薄玻璃也不会漏）。 */
export function wallBetween(ax: number, ay: number, az: number, bx: number, by: number, bz: number) {
  return barriers.some((s) => {
    let t0 = 0, t1 = 1;
    for (const [a, b, lo, hi] of [[ax, bx, s.x - s.hx, s.x + s.hx], [ay, by, s.y0, s.y1], [az, bz, s.z - s.hz, s.z + s.hz]]) {
      const d = b - a;
      if (Math.abs(d) < 1e-9) { if (a < lo || a > hi) return false; continue; }
      const p = (lo - a) / d, q = (hi - a) / d;
      t0 = Math.max(t0, Math.min(p, q)); t1 = Math.min(t1, Math.max(p, q));
    }
    return t0 < t1;
  });
}

// 粗筛网格
const BUCKET = 8, buckets = new Map<number, Solid[]>(), key = (i: number, j: number) => i * 1000 + j;
for (const s of solids) {
  const ex = Math.abs(s.cos) * s.hx + Math.abs(s.sin) * s.hz + 1, ez = Math.abs(s.sin) * s.hx + Math.abs(s.cos) * s.hz + 1;
  for (let i = Math.floor((s.x - ex) / BUCKET); i <= Math.floor((s.x + ex) / BUCKET); i++)
    for (let j = Math.floor((s.z - ez) / BUCKET); j <= Math.floor((s.z + ez) / BUCKET); j++) {
      const k = key(i, j), b = buckets.get(k);
      if (b) b.push(s); else buckets.set(k, [s]);
    }
}
const EMPTY: Solid[] = [];
export const solidsNear = (x: number, z: number) => buckets.get(key(Math.floor(x / BUCKET), Math.floor(z / BUCKET))) ?? EMPTY;

/** 两点之间是否隔着障碍物。 */
export function sightBlocked(ax: number, ay: number, az: number, bx: number, by: number, bz: number) {
  const n = Math.ceil(Math.hypot(bx - ax, by - ay, bz - az) / 0.25);
  for (let i = 1; i < n; i++) {
    const x = ax + (bx - ax) * i / n, y = ay + (by - ay) * i / n, z = az + (bz - az) * i / n;
    if (y < terrainHeight(x, z)) return true;
    for (const s of solidsNear(x, z)) if (!s.tree && y > s.y0 && y < s.y1) { const c = probe(s, x, z); if (c.dist < 0 && y < c.top) return true; }
  }
  return false;
}

// 物品与世界的碰撞：物品一律按球算。服务器用它做物理和摆放，客户端用它画手里的东西。
import { shutGates, solidsNear } from './map.ts';
import { probe } from './solid.ts';
import { terrainHeight } from './terrain.ts';

interface Ball { x: number; y: number; z: number; r: number }

/** 把球推出墙、门和地面，直接改 b 的位置。每推一次调用 onHit，参数是推出的方向。返回是否碰到东西。 */
export function pushOut(b: Ball, onHit?: (nx: number, ny: number, nz: number) => void) {
  let touching = false;
  const hit = (nx: number, ny: number, nz: number, depth: number) => {
    b.x += nx * depth; b.y += ny * depth; b.z += nz * depth;
    onHit?.(nx, ny, nz);
    touching = true;
  };
  for (const list of [solidsNear(b.x, b.z), shutGates()]) for (const s of list) {
    if (b.y - b.r >= s.y1 || b.y + b.r <= s.y0) continue;
    const c = probe(s, b.x, b.z), side = Math.max(0, c.dist);
    const dy = b.y > c.top ? b.y - c.top : b.y < s.y0 ? b.y - s.y0 : 0;
    const d = Math.hypot(side, dy);
    if (d >= b.r) continue;
    if (d > 1e-6) hit(c.nx * side / d, dy / d, c.nz * side / d, b.r - d);
    else if (c.top - b.y < -c.dist) hit(0, 1, 0, c.top - b.y + b.r);
    else hit(c.nx, 0, c.nz, b.r - c.dist);
  }
  const e = 0.3, gx = (terrainHeight(b.x + e, b.z) - terrainHeight(b.x - e, b.z)) / (2 * e), gz = (terrainHeight(b.x, b.z + e) - terrainHeight(b.x, b.z - e)) / (2 * e);
  const n = 1 / Math.hypot(gx, 1, gz), depth = b.r - (b.y - terrainHeight(b.x, b.z)) * n;
  if (depth > 0) hit(-gx * n, n, -gz * n, depth);
  return touching;
}

/**
 * 从人身上一点点伸到目标位置，碰到东西就停在那里，所以隔着墙也塞不过去。
 * 半径从小长到大：人贴着墙时，大球一开始就会碰到身后的墙，会被多推出一截。
 */
export function reachOut(from: { x: number; y: number; z: number; h: number }, to: { x: number; y: number; z: number }, r: number) {
  const n = 12, y = from.y + from.h * 0.6, b = { x: from.x, y, z: from.z, r };
  for (let i = 1; i <= n; i++) {
    b.x += (to.x - from.x) / n; b.y += (to.y - y) / n; b.z += (to.z - from.z) / n;
    b.r = r * Math.min(1, 2 * i / n);
    pushOut(b);
  }
  return { x: b.x, y: b.y, z: b.z };
}

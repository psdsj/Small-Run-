// 可抓取的物品：服务器权威的简单物理，一律当作球体处理。
import { gates, propSpawns, solidsNear } from '../shared/world/map.ts';
import type { PropSpawn } from '../shared/world/props.ts';
import { probe } from '../shared/world/solid.ts';
import { terrainHeight, WATER } from '../shared/world/terrain.ts';
import type { PropBody } from '../shared/player/interact.ts';
import { DT, type PlayerState, RADIUS } from '../shared/player/sim.ts';

const GRAVITY = 9.81, BOUNCE = 0.45, ROLL_DRAG = 1.1, TOOL_DRAG = 7;

export interface LiveProp extends PropBody { vx: number; vy: number; vz: number; holder: number; asleep: boolean; yaw: number; on: boolean; spawn: PropSpawn }

const restY = (s: PropSpawn) => s.y ?? terrainHeight(s.x, s.z) + s.r;

export const createProps = (): LiveProp[] => propSpawns.map((s, i) => ({
  id: i + 1, x: s.x, y: restY(s), z: s.z, r: s.r, vx: 0, vy: 0, vz: 0, holder: 0, asleep: false, yaw: 0, on: false, spawn: s,
}));

/** 推出障碍物并反弹，返回是否接触到东西。 */
function collide(b: LiveProp) {
  let touching = false;
  const hit = (nx: number, ny: number, nz: number, depth: number) => {
    b.x += nx * depth; b.y += ny * depth; b.z += nz * depth;
    const vn = b.vx * nx + b.vy * ny + b.vz * nz;
    if (vn < 0) { const k = vn < -1 ? 1 + BOUNCE : 1; b.vx -= k * vn * nx; b.vy -= k * vn * ny; b.vz -= k * vn * nz; }
    touching = true;
  };
  for (const s of [...solidsNear(b.x, b.z), ...gates]) {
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

export function stepProp(b: LiveProp, players: Iterable<PlayerState>) {
  // 走路能把球踢开
  for (const p of players) {
    if (p.held || p.y > b.y + b.r || p.y + p.h < b.y - b.r) continue;
    const dx = b.x - p.x, dz = b.z - p.z, d = Math.hypot(dx, dz), gap = RADIUS + b.r - d;
    if (gap <= 0) continue;
    const nx = d > 1e-3 ? dx / d : 1, nz = d > 1e-3 ? dz / d : 0;
    b.x += nx * Math.min(gap, 0.12); b.z += nz * Math.min(gap, 0.12);
    const kick = (p.vx * nx + p.vz * nz) * 1.15 - (b.vx * nx + b.vz * nz);
    if (kick > 0) { b.vx += nx * kick; b.vz += nz * kick; }
    b.asleep = false;
  }
  if (b.asleep) return;
  b.vy -= GRAVITY * DT;
  // 飞得快时分几小步走，否则一帧就能穿过薄玻璃
  const n = Math.ceil(Math.hypot(b.vx, b.vy, b.vz) * DT / (b.r * 0.5)) || 1;
  let touching = false;
  for (let i = 0; i < n; i++) {
    b.x += b.vx * DT / n; b.y += b.vy * DT / n; b.z += b.vz * DT / n;
    touching = collide(b) || touching;
  }
  if (touching) {
    const k = Math.exp(-(b.spawn.kind === 'ball' ? ROLL_DRAG : TOOL_DRAG) * DT);
    b.vx *= k; b.vz *= k;
    if (Math.hypot(b.vx, b.vy, b.vz) < 0.08) { b.vx = b.vy = b.vz = 0; b.asleep = true; }
  }
  if (b.y < WATER - 0.6) { // 掉进海里 → 回到原处
    const s = b.spawn;
    Object.assign(b, { x: s.x, y: s.y ?? terrainHeight(s.x, s.z) + 1.5, z: s.z, vx: 0, vy: 0, vz: 0 });
  }
}

/** 从持有者身上一点点移到目标位置，这样隔着墙也塞不过去。 */
export function placeProp(b: LiveProp, from: PlayerState, to: { x: number; y: number; z: number }) {
  const x = from.x, y = from.y + from.h * 0.6, z = from.z, n = 6;
  b.x = x; b.y = y; b.z = z; b.vx = b.vy = b.vz = 0;
  for (let i = 0; i < n; i++) { b.x += (to.x - x) / n; b.y += (to.y - y) / n; b.z += (to.z - z) / n; collide(b); }
  b.vx = b.vy = b.vz = 0; b.asleep = false;
}

// 可抓取的物品：服务器权威的简单物理，一律当作球体处理。
import { propSpawns, shutGates, solidsNear } from '../shared/world/map.ts';
import type { PropSpawn } from '../shared/world/props.ts';
import { probe } from '../shared/world/solid.ts';
import { terrainHeight, WATER } from '../shared/world/terrain.ts';
import type { PropBody } from '../shared/player/interact.ts';
import { DT, type PlayerState, touchProp } from '../shared/player/sim.ts';

const GRAVITY = 9.81, BOUNCE = 0.45, ROLL_DRAG = 1.1, TOOL_DRAG = 7;
const MAX_PUSH = 0.1; // 物品一个 tick 最多被另一件挤开多远；再大就可能越过薄玻璃的中线

export interface LiveProp extends PropBody { vx: number; vy: number; vz: number; holder: number; asleep: boolean; yaw: number; on: boolean; spawn: PropSpawn }

const restY = (s: PropSpawn) => s.y ?? terrainHeight(s.x, s.z) + s.r;

export const createProps = (): LiveProp[] => propSpawns.map((s, i) => ({
  id: i + 1, x: s.x, y: restY(s), z: s.z, r: s.r, vx: 0, vy: 0, vz: 0, holder: 0, asleep: false, yaw: s.yaw ?? 0, on: false, spawn: s,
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
  for (const s of [...solidsNear(b.x, b.z), ...shutGates()]) {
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
    const c = touchProp(p, b);
    if (!c || c.gap < 1e-4) continue;
    const { nx, ny, nz } = c, push = Math.min(c.gap, 0.12);
    b.x += nx * push; b.y += ny * push; b.z += nz * push;
    const kick = (p.vx * nx + p.vy * ny + p.vz * nz) * 1.15 - (b.vx * nx + b.vy * ny + b.vz * nz);
    if (kick > 0) { b.vx += nx * kick; b.vy += ny * kick; b.vz += nz * kick; }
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

/** 物品互相碰撞：按体积分配动量；拿在手里的推不动，只会撞开别的。 */
export function collideProps(props: LiveProp[], players: Map<number, PlayerState>) {
  const still = { vx: 0, vy: 0, vz: 0 };
  for (let i = 0; i < props.length; i++) for (let j = i + 1; j < props.length; j++) {
    const a = props[i], b = props[j];
    if ((a.holder || a.asleep) && (b.holder || b.asleep) && !a.holder === !b.holder) continue;
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, d = Math.hypot(dx, dy, dz), gap = a.r + b.r - d;
    if (gap < 1e-3) continue; // 留一点余量，挨着的才能一起静止
    const nx = d > 1e-3 ? dx / d : 1, ny = d > 1e-3 ? dy / d : 0, nz = d > 1e-3 ? dz / d : 0;
    const wa = a.holder ? 0 : 1 / a.r ** 3, wb = b.holder ? 0 : 1 / b.r ** 3, ka = wa / (wa + wb), kb = wb / (wa + wb);
    // 手里的物品自身速度恒为 0，按拿着它的人算
    const va = a.holder ? players.get(a.holder) ?? still : a, vb = b.holder ? players.get(b.holder) ?? still : b;
    const vn = (vb.vx - va.vx) * nx + (vb.vy - va.vy) * ny + (vb.vz - va.vz) * nz;
    const impulse = vn < 0 ? -vn * (vn < -1 ? 1 + BOUNCE : 1) : 0, push = Math.min(gap, MAX_PUSH);
    for (const [o, k] of [[a, -ka], [b, kb]] as const) {
      if (o.holder) continue;
      o.x += nx * push * k; o.y += ny * push * k; o.z += nz * push * k;
      o.vx += nx * impulse * k; o.vy += ny * impulse * k; o.vz += nz * impulse * k;
      o.asleep = false;
      collide(o);
    }
  }
}

/** 从持有者身上一点点移到目标位置，这样隔着墙也塞不过去。 */
export function placeProp(b: LiveProp, from: PlayerState, to: { x: number; y: number; z: number }) {
  const x = from.x, y = from.y + from.h * 0.6, z = from.z, n = 6;
  b.x = x; b.y = y; b.z = z; b.vx = b.vy = b.vz = 0;
  for (let i = 0; i < n; i++) { b.x += (to.x - x) / n; b.y += (to.y - y) / n; b.z += (to.z - z) / n; collide(b); }
  b.vx = b.vy = b.vz = 0; b.asleep = false;
}

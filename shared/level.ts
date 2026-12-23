// 关卡数据：地形（见 terrain.ts）+ 一组"柱体"（水平截面为矩形或圆，底面水平，顶面可倾斜）。
// 服务器碰撞和客户端渲染都读这份数据，所以看到的就是能碰到的。

import { environments, noise, pathDistance, riverX, STONES, terrainHeight } from './terrain.ts';

export interface Solid {
  kind: 'box' | 'cyl' | 'ramp';
  x: number; z: number;
  y0: number; y1: number;      // 底、顶高度。ramp 的顶面沿本地 -Z 从 y0 升到 y1
  hx: number; hz: number;      // 半尺寸；cyl 用 hx 作半径
  yaw: number; cos: number; sin: number;
  color: string;
  tree?: 'fir' | 'leafy';      // 碰撞只有树干，树冠由 client/src/env/plants.ts 画
  rock?: true;                 // 仅影响渲染：画成天然岩石
  glass?: boolean;             // 由 client/src/glass.ts 单独画
}

export const GROUND = 1;       // 中央平地高度
export const WATER = 0;
export { terrainHeight };

export const solids: Solid[] = [];
function add(kind: Solid['kind'], x: number, z: number, y0: number, y1: number, hx: number, hz: number, color: string, yaw = 0) {
  const s: Solid = { kind, x, z, y0, y1, hx, hz, yaw, cos: Math.cos(yaw), sin: Math.sin(yaw), color };
  solids.push(s);
  return s;
}

const G = GROUND, YELLOW = '#f2c14e', RED = '#e4572e', BLUE = '#3d6fb6', TEAL = '#2a9d8f', WHITE = '#f4efe6', ROCK = '#a9a29a', TRUNK = '#7a5a44';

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

// 第一关「起雾的玻璃」：A（西，暖色）、B（东，冷色）两个房间，中间隔着一整面玻璃
export const GLASS = { z: 21, w: 4, y: G + 0.6, h: 1.9, half: 0.05 }; // 玻璃位于 x = 0 平面，w 沿 Z
export const ROOMS = [{ side: -1, wall: '#dc8a5c', accent: RED }, { side: 1, wall: '#6f9fc4', accent: BLUE }];
const TOP = G + 3.3; // 举着队友也站得直
export const ROOF = TOP;
/** 转门：中心在 (±x, z)，hx 为净宽的一半，hz 为纵深的一半 */
export const DOOR = { x: 3, z: GLASS.z - 2.55, hx: 0.95, hz: 0.7, top: G + 2.4 };
/** 只挡物品、不挡人的区域，也不能隔着它伸手抓东西 */
export const gates: Solid[] = [];
const firstWall = solids.length;
for (const { side, wall } of ROOMS) {
  add('box', side * 2.45, GLASS.z + 2.55, G - 0.5, TOP, 2.45, 0.15, wall);
  add('box', side * 4.75, GLASS.z, G - 0.5, TOP, 0.15, 2.4, wall);
  add('box', side * 1.025, DOOR.z, G - 0.5, TOP, 1.025, 0.15, wall);
  add('box', side * 4.425, DOOR.z, G - 0.5, TOP, 0.475, 0.15, wall);
  add('box', side * DOOR.x, DOOR.z, DOOR.top, TOP, DOOR.hx, 0.15, wall);
}
add('box', 0, GLASS.z, G, GLASS.y, 0.15, 2.4, WHITE);
add('box', 0, GLASS.z, GLASS.y + GLASS.h, TOP, 0.15, 2.4, WHITE);
for (const s of [-1, 1]) add('box', 0, GLASS.z + s * 2.2, GLASS.y, GLASS.y + GLASS.h, 0.15, 0.2, WHITE);
add('box', 0, GLASS.z, GLASS.y, GLASS.y + GLASS.h, GLASS.half, GLASS.w / 2, '#ffffff').glass = true;
const walls = solids.slice(firstWall);
add('box', 0, GLASS.z, TOP, TOP + 0.2, 5.1, 2.9, WHITE);
add('box', 0, GLASS.z, G - 0.5, G + 0.1, 4.95, 2.75, '#94826f');
for (const { side, accent } of ROOMS) {
  const x = side * DOOR.x;
  for (const s of [-1, 1]) add('box', x + s * (DOOR.hx + 0.03), DOOR.z, G - 0.5, DOOR.top, 0.05, DOOR.hz, accent);
  add('box', x, DOOR.z, DOOR.top, DOOR.top + 0.12, DOOR.hx + 0.08, DOOR.hz, accent);
  add('box', x, DOOR.z, G - 0.5, G + 0.1, DOOR.hx + 0.02, DOOR.hz, '#94826f');
  add('cyl', x, DOOR.z, G, DOOR.top, 0.05, 0.05, WHITE);
  gates.push({ kind: 'box', x, z: DOOR.z, y0: G - 0.5, y1: DOOR.top, hx: DOOR.hx, hz: DOOR.hz, yaw: 0, cos: 1, sin: 0, color: '' });
}
/** 是否在转门里：返回门的中心 x，不在则为 0。 */
export const turnstileAt = (x: number, y: number, z: number) =>
  (Math.abs(Math.abs(x) - DOOR.x) < DOOR.hx && Math.abs(z - DOOR.z) < DOOR.hz && y > G - 0.5 && y < DOOR.top ? Math.sign(x) * DOOR.x : 0);
const STAND = G + 0.85;
for (const { side, accent } of ROOMS) for (const z of side < 0 ? [-1.2, 1.2] : [-1.2]) add('cyl', side * 3.9, GLASS.z + z, G, STAND, 0.28, 0.28, accent);

/** 所在的隔音房间：1 = A，2 = B，0 = 室外。不同的编号之间声音完全不通。 */
export const roomAt = (x: number, y: number, z: number) =>
  (Math.abs(x) < 4.75 && Math.abs(z - GLASS.z) < 2.55 && y > G - 0.5 && y < TOP + 0.2 ? (x < 0 ? 1 : 2) : 0);

/** 线段是否穿过房间的墙、玻璃或转门（精确求交，薄玻璃也不会漏）。 */
export function wallBetween(ax: number, ay: number, az: number, bx: number, by: number, bz: number) {
  return [...walls, ...gates].some((s) => {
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

// 树与岩石（固定种子，两端一致）
let seed = 20261;
const rnd = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
for (let i = 0; i < 150; i++) {
  const a = rnd() * Math.PI * 2, r = 28 + rnd() * 34, x = Math.cos(a) * r, z = Math.sin(a) * r;
  const size = rnd(), rock = rnd() < 0.25, y = terrainHeight(x, z);
  if (y < 0.6 || Math.hypot(x + 30, z + 32) < 9) continue;
  if (rock) add('cyl', x, z, y - 1, y + 0.4 + size * 1.3, 0.7 + size * 1.4, 0.7 + size * 1.4, ROCK).rock = true;
  else add('cyl', x, z, y - 0.5, y + 2.2 + size * 2, 0.16 + size * 0.12, 0.16 + size * 0.12, TRUNK).tree = noise(x / 18, z / 18) > 0.5 ? 'fir' : 'leafy';
}

// 山川与河谷里的树和岩石
for (const e of environments.slice(1)) {
  const valley = e.id === 'valley', taken: { x: number; z: number; r: number }[] = [];
  // 不挡住主要的视线：进来时望向湖或河，以及小路尽头的观景台
  const [endX, endZ] = e.path.at(-1)!, view = (x: number, z: number) => {
    const ahead = e.spawn.z - z, side = Math.abs(x - e.spawn.x + ahead * Math.tan(e.spawn.yaw));
    return ahead > 0 && ahead < (valley ? 40 : 110) && side < 6 + ahead * 0.3 || Math.hypot(x - endX, z - endZ) < 24;
  };
  const free = (x: number, z: number, r: number) => (r > 1.05 ? !view(x, z) : true) && pathDistance(e, x, z) > r + 1.6 && Math.hypot(x - e.spawn.x, z - e.spawn.z) > r + 7
    && taken.every((t) => Math.hypot(x - t.x, z - t.z) > r + t.r);
  const slope = (x: number, z: number) => Math.hypot(e.grid.at(x + 1, z) - e.grid.at(x - 1, z), e.grid.at(x, z + 1) - e.grid.at(x, z - 1)) / 2;
  for (let i = 0; i < 4200; i++) {
    const x = (rnd() * 2 - 1) * 154, z = (rnd() * 2 - 1) * 154, size = rnd(), kind = rnd(), y = e.grid.at(x, z);
    // 岩石多在水边和崖脚
    const steep = slope(x, z), rocky = y < 1.2 || steep > 0.55;
    if (kind < (rocky ? 0.1 : 0.012)) {
      const r = 0.45 + size * size * 2.2;
      if (y < -0.9 || steep > 1.1 || !free(x, z, r)) continue;
      taken.push({ x, z, r });
      add('cyl', e.x + x, z, y - 1.2, y + r * (0.55 + 0.5 * rnd()), r, r, ROCK).rock = true;
      continue;
    }
    // 树聚成林，林间留出草地
    const wood = noise(x / 38 + 60, z / 38) + 0.35 * noise(x / 11, z / 11 + 30);
    if (y < 1.5 || y > 75 || steep > 0.75 || wood < (valley ? 0.72 : 0.66) || !free(x, z, 1.1 + size * 0.8)) continue;
    taken.push({ x, z, r: 1.1 + size * 0.8 });
    const fir = !valley || y > 14 || noise(x / 25 + 5, z / 25) > 0.66;
    add('cyl', e.x + x, z, y - 0.5, y + (fir ? 7 + size * 8 : 6 + size * 4), 0.17 + size * 0.17, 0.17 + size * 0.17, TRUNK).tree = fir ? 'fir' : 'leafy';
  }
  // 河上的踏脚石
  if (valley) for (let i = -7; i <= 7; i++) {
    const r = 0.62 + (i & 1) * 0.12, x = riverX(STONES) + i * 1.75, z = STONES + Math.sin(i * 2.1) * 0.4;
    const top = Math.abs(i) < 7 ? 0.24 + (i & 1) * 0.08 : Math.max(0.06, Math.min(0.28, e.grid.at(x + Math.sign(i) * (r + 0.25), z) + 0.22)); // 两头的要能从岸上直接迈上去
    add('cyl', e.x + x, z, -3, top, r, r, ROCK).rock = true;
  }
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

export interface Contact { dist: number; nx: number; nz: number; top: number }
const contact: Contact = { dist: 0, nx: 0, nz: 0, top: 0 };

/** 点到柱体水平截面的有符号距离（内部为负）、外法线，以及最近点处的顶面高度。返回值会被复用。 */
export function probe(s: Solid, x: number, z: number): Contact {
  const dx = x - s.x, dz = z - s.z, c = contact;
  c.top = s.y1;
  if (s.kind === 'cyl') {
    const d = Math.hypot(dx, dz);
    c.dist = d - s.hx;
    c.nx = d > 1e-6 ? dx / d : 1;
    c.nz = d > 1e-6 ? dz / d : 0;
    return c;
  }
  const lx = dx * s.cos - dz * s.sin, lz = dx * s.sin + dz * s.cos; // 世界 → 本地
  const px = Math.max(-s.hx, Math.min(s.hx, lx)), pz = Math.max(-s.hz, Math.min(s.hz, lz));
  let nx = lx - px, nz = lz - pz;
  const d = Math.hypot(nx, nz);
  if (d > 1e-9) { c.dist = d; nx /= d; nz /= d; } else {
    const ox = s.hx - Math.abs(lx), oz = s.hz - Math.abs(lz);
    c.dist = -Math.min(ox, oz);
    nx = ox < oz ? Math.sign(lx) || 1 : 0;
    nz = ox < oz ? 0 : Math.sign(lz) || 1;
  }
  c.nx = nx * s.cos + nz * s.sin;
  c.nz = -nx * s.sin + nz * s.cos;
  if (s.kind === 'ramp') c.top = s.y0 + (s.y1 - s.y0) * ((s.hz - pz) / (2 * s.hz));
  return c;
}

/** 可抓取的物品。r 是碰撞球半径；除球以外都是单手拿的工具。y 为放在台子上时的球心高度，省略则放在地面。 */
export type PropKind = 'ball' | 'torch' | 'radio' | 'kettle' | 'ice' | 'cloth';
export interface PropSpawn { kind: PropKind; x: number; z: number; r: number; color: string; y?: number }
export const propSpawns: PropSpawn[] = [
  { kind: 'ball', x: -4, z: 9, r: 0.24, color: '#f2c14e' }, { kind: 'ball', x: -2.5, z: 10, r: 0.24, color: '#e4572e' }, { kind: 'ball', x: -1, z: 9.2, r: 0.24, color: '#3d6fb6' },
  { kind: 'ball', x: 6, z: 5, r: 0.36, color: '#f4efe6' }, { kind: 'ball', x: -7, z: -1.5, r: 0.36, color: '#2a9d8f' },
  { kind: 'ball', x: 3, z: 15, r: 0.62, color: '#e4572e' }, { kind: 'ball', x: 7, z: -15, r: 0.62, color: '#8d6cab' },
  { kind: 'torch', x: 1.6, z: 6.3, r: 0.12, color: '#f2c14e' }, { kind: 'torch', x: 2.6, z: 6, r: 0.12, color: '#e4572e' }, { kind: 'torch', x: 3.5, z: 5.5, r: 0.12, color: '#4ea5d9' },
  { kind: 'radio', x: -1.6, z: 6.3, r: 0.15, color: '#f2c14e' }, { kind: 'radio', x: -2.6, z: 6, r: 0.15, color: '#4ea5d9' }, { kind: 'radio', x: -3.5, z: 5.5, r: 0.15, color: '#e4572e' },
  { kind: 'kettle', x: -3.9, z: GLASS.z - 1.2, r: 0.14, color: '#e4572e', y: STAND + 0.14 }, { kind: 'cloth', x: -3.9, z: GLASS.z + 1.2, r: 0.1, color: '#f2c14e', y: STAND + 0.1 },
  { kind: 'ice', x: 3.9, z: GLASS.z - 1.2, r: 0.14, color: '#bfe9ff', y: STAND + 0.14 },
];

/** 一昼夜的长度（分钟）与其中夜晚开始的位置；时间用 0–1 表示，0 是清晨。 */
export const DAY_MINUTES = 16;
export const NIGHT_FROM = 0.65;

export function spawnPoint(id: number) {
  const a = id * 2.4; // 小岛广场
  return { x: Math.cos(a) * 3, y: G + 0.15, z: Math.sin(a) * 3 };
}

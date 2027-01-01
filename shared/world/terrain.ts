// 各个环境的地形。它们在同一个世界里沿 X 方向隔得很远，所以碰撞、联机、语音都不用区分环境。
// 高度场由服务器和客户端各自算出，结果必须一致：只用整数哈希和确定的公式，不要引入随机数。

import { type LevelId, levelOffset, ROW } from '../levels/sites.ts';
import { coastHeight } from './coast.ts';

/** 小岛中央平地的高度，以及各环境共同的水面高度 */
export const GROUND = 1;
export const WATER = 0;

const smooth = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** 正方形网格上的高度，坐标相对网格中心。 */
export class Grid {
  readonly half: number; readonly cell: number; readonly n: number; readonly data: Float32Array;
  constructor(half: number, cell: number, height: (x: number, z: number) => number) {
    this.half = half; this.cell = cell;
    const n = this.n = (half * 2) / cell + 1;
    this.data = new Float32Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) this.data[j * n + i] = height(i * cell - half, j * cell - half);
  }
  get(i: number, j: number) { return this.data[j * this.n + i]; }
  /** 与渲染网格完全相同的三角形插值。 */
  at(x: number, z: number) {
    const { n } = this;
    const u = Math.max(0, Math.min(n - 1.001, (x + this.half) / this.cell));
    const v = Math.max(0, Math.min(n - 1.001, (z + this.half) / this.cell));
    const i = Math.floor(u), j = Math.floor(v), fu = u - i, fv = v - j;
    const a = this.get(i, j), b = this.get(i + 1, j), c = this.get(i, j + 1), d = this.get(i + 1, j + 1);
    return fu + fv <= 1 ? a + (b - a) * fu + (c - a) * fv : d + (c - d) * (1 - fu) + (b - d) * (1 - fv);
  }
}

// ---------- 噪声 ----------
const hash = (i: number, j: number) => {
  let h = Math.imul(i, 0x27d4eb2d) ^ Math.imul(j, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
};
const out = { v: 0, dx: 0, dz: 0 };
/** 平滑噪声（0–1）及其导数。返回值会被复用。 */
function noised(x: number, z: number) {
  const i = Math.floor(x), j = Math.floor(z), f = x - i, g = z - j;
  const u = f * f * (3 - 2 * f), w = g * g * (3 - 2 * g), du = 6 * f * (1 - f), dw = 6 * g * (1 - g);
  const a = hash(i, j), b = hash(i + 1, j), c = hash(i, j + 1), d = hash(i + 1, j + 1), k = a - b - c + d;
  out.v = a + (b - a) * u + (c - a) * w + k * u * w;
  out.dx = du * (b - a + k * w); out.dz = dw * (c - a + k * u);
  return out;
}
export const noise = (x: number, z: number) => noised(x, z).v;
/** 山体：越陡的地方细节越少，得到类似侵蚀的山脊与沟壑。约 0–1。 */
function eroded(x: number, z: number, octaves = 8) {
  let sum = 0, amp = 0.5, dx = 0, dz = 0;
  for (let o = 0; o < octaves; o++) {
    const { v, dx: gx, dz: gz } = noised(x, z);
    dx += gx; dz += gz;
    sum += amp * v / (1 + dx * dx + dz * dz);
    amp *= 0.46;
    [x, z] = [(0.8 * x - 0.6 * z) * 2 + 17.3, (0.6 * x + 0.8 * z) * 2 - 9.1];
  }
  return sum;
}
const rolling = (x: number, z: number) => noise(x / 34, z / 34) + 0.4 * noise(x / 13 + 7, z / 13) + 0.12 * noise(x / 5, z / 5 + 3) - 0.76;

// ---------- 小路 ----------
type Point = [x: number, z: number, y: number];
/** 到折线小路的距离，以及最近点处的路面高度 */
function nearPath(path: Point[], x: number, z: number) {
  let dist = Infinity, y = 0;
  for (let i = 1; i < path.length; i++) {
    const [ax, az, ay] = path[i - 1], [bx, bz, by] = path[i], ex = bx - ax, ez = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez)));
    const d = Math.hypot(x - ax - ex * t, z - az - ez * t);
    if (d < dist) { dist = d; y = mix(ay, by, t); }
  }
  return { dist, y };
}
/** 用 Catmull-Rom 把控制点连成平滑的线 */
function curve(points: Point[], steps = 8) {
  const result: Point[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const p = [points[Math.max(0, i - 1)], points[i], points[i + 1], points[Math.min(points.length - 1, i + 2)]];
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      result.push([0, 1, 2].map((k) => {
        const [a, b, c, d] = p.map((q) => q[k]);
        return 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
      }) as Point);
    }
  }
  return [...result, points.at(-1)!];
}
/** 在坡上削出一条能走的路 */
function carve(h: number, path: Point[], x: number, z: number) {
  const { dist, y } = nearPath(path, x, z);
  return dist > 16 ? h : mix(y + (h - y) * 0.04, h, smooth(2.5, 16, dist));
}

// ---------- 小岛 ----------
function islandHeight(x: number, z: number) {
  const r = Math.hypot(x, z);
  const hills = 2.2 + 1.7 * Math.sin(x * 0.085 + 1.3) * Math.cos(z * 0.075)
    + 1.1 * Math.sin(x * 0.05 - z * 0.11) + 0.35 * Math.sin(x * 0.4 + z * 0.31);
  const inland = GROUND + Math.max(0, hills) * smooth(27, 42, r);
  return inland + (-5 - inland) * smooth(58, 84, r);
}

// ---------- 山川：群山环抱的湖与草甸，一条小路通往观景台 ----------
const LAKE = { x: -14, z: -22 };
const MOUNTAIN_PATH = curve([[4, 98, 3], [26, 82, 3.2], [52, 66, 5], [76, 44, 10], [92, 16, 17], [94, -14, 24], [106, -38, 31], [98, -58, 36], [86, -64, 37]]);
function mountainHeight(x: number, z: number) {
  const r = Math.hypot(x, z), a = Math.atan2(x, -z); // 0 = 正北，也就是进来时面对的方向
  const lakeR = Math.hypot((x - LAKE.x) / 1.25, z - LAKE.z) + (noise(x / 22 + 40, z / 22) - 0.5) * 26;
  let h = 2.6 + rolling(x, z) * 3.4 * smooth(30, 70, lakeR);
  const facing = 0.62 + 0.38 * Math.cos(a * 0.9);
  const wall = smooth(62, 330, r + (noise(x / 60 + 3, z / 60) - 0.5) * 60);
  h += wall * facing * (40 + 760 * eroded(x / 560 + 3.7, z / 560 + 1.2));
  // 尖锐的山脊线
  const crest = (s: number, o: number) => 1 - Math.abs(2 * noise(x / s + o, z / s - o) - 1);
  h += wall * (34 * crest(95, 4) + 15 * crest(41, 11) + 7 * crest(19, 23) - 24) * smooth(0.1, 0.6, wall);
  h += smooth(70, 150, r) * 16 * eroded(x / 70, z / 70 + 5, 5);
  h = carve(h, MOUNTAIN_PATH, x, z);
  return mix(-3.2, h, smooth(24, 46, lakeR)); // 湖盆
}

// ---------- 河谷：蜿蜒的河，两岸砾石滩、草地，再外面是层状的崖壁 ----------
export const riverX = (z: number) => 24 * Math.sin(z * 0.021) + 9 * Math.sin(z * 0.047 + 1);
/** 可以蹚水过河的浅滩 */
const FORD = 58;
export const STONES = -14; // 踏脚石过河的位置
const VALLEY_PATH = curve(([[20, 116, 2.4], [19, 92, 2.4], [17, 62, 2.1], [17, 34, 2.4], [20, 8, 4], [32, -12, 9], [44, -34, 15], [52, -58, 21], [56, -78, 26], [50, -86, 27]] as Point[]).map(([off, z, y]) => [riverX(z) + off, z, y]));
function valleyHeight(x: number, z: number) {
  const slope = 24 * 0.021 * Math.cos(z * 0.021) + 9 * 0.047 * Math.cos(z * 0.047 + 1);
  const side = (x - riverX(z)) / Math.hypot(1, slope), d = Math.abs(side) + (noise(x / 9 + 11, z / 9) - 0.5) * 3;
  const bank = 0.5 + 0.5 * Math.sin(z * 0.03 + (side > 0 ? 0 : 2.5)); // 一侧是宽滩，另一侧是陡岸
  const bed = mix(-1.9, -0.45, smooth(12, 3, Math.abs(z - FORD)));
  let h = mix(bed, 0.55, smooth(5.5, 10.5, d));
  h += (1.7 + rolling(x, z) * 2.6) * smooth(10, mix(16, 30, bank), d);
  const w = d + (noise(x / 45, z / 45 + 9) - 0.5) * 34;
  const rise = smooth(34, 150, w) * 92 + smooth(120, 520, w) * 150;
  const rough = eroded(x / 150 + 8.1, z / 150, 7);
  let wall = rise * (0.45 + 1.25 * rough);
  const layer = 17, k = wall / layer + noise(x / 40, z / 40 + 20) * 1.6, f = k - Math.floor(k); // 层状岩石：缓坡与陡崖交替
  const banded = smooth(0.35, 0.65, noise(x / 55 + 9, z / 70)); // 有的坡段是岩层，有的是草坡
  wall += (smooth(0.45, 0.95, f) - f) * layer * 0.75 * banded * smooth(3, 14, wall);
  return carve(h + wall, VALLEY_PATH, x, z);
}

// ---------- 关卡场地：一块平地，见 shared/levels/sites.ts ----------
const flatHeight = () => GROUND;
const FLAT_HALF = Math.max(96, Math.ceil(ROW / 4) * 2 + 40);

/** 有自然景物的环境 */
export type WildId = 'island' | 'mountain' | 'valley' | 'coast';
export interface Environment {
  id: WildId | 'levels';
  name: string; about: string;
  x: number;                 // 中心的世界坐标（z 都是 0）
  grid: Grid;                // 能走的范围
  height: (x: number, z: number) => number; // 范围之外的远景也用它
  path: Point[];
  edge: number;              // 走到离中心这么远（方形）为止
  spawn: { x: number; z: number; yaw: number };
}
/** 相邻环境中心的间隔 */
export const SPACING = 2048;
export const environments: Environment[] = [
  { id: 'island', name: '小岛', about: '广场、染色棚和关卡大厅', x: 0, height: islandHeight, grid: new Grid(96, 2, islandHeight), path: [], edge: Infinity, spawn: { x: 0, z: 0, yaw: 0 } },
  { id: 'mountain', name: '山川', about: '雪山、湖泊和云杉林', x: SPACING, height: mountainHeight, grid: new Grid(160, 2, mountainHeight), path: MOUNTAIN_PATH, edge: 136, spawn: { x: 4, z: 96, yaw: 0.12 } },
  { id: 'valley', name: '河谷', about: '蜿蜒的河与层状崖壁', x: SPACING * 2, height: valleyHeight, grid: new Grid(160, 2, valleyHeight), path: VALLEY_PATH, edge: 136, spawn: { x: riverX(108) + 19, z: 108, yaw: 0.1 } },
  { id: 'levels', name: '关卡', about: '全部关卡排成一排', x: -SPACING, height: flatHeight, grid: new Grid(FLAT_HALF, 2, flatHeight), path: [], edge: FLAT_HALF - 8, spawn: { x: 0, z: -12, yaw: Math.PI } },
  { id: 'coast', name: '海岸', about: '码头、吊桥、礁石湾和崖壁', x: SPACING * 3, height: coastHeight, grid: new Grid(96, 1, coastHeight), path: [], edge: 88, spawn: { x: 0, z: -5, yaw: 0 } },
];
/** 某处属于哪个环境 */
export const environmentAt = (x: number) => westToEast[Math.max(0, Math.min(westToEast.length - 1, Math.round((x - westToEast[0].x) / SPACING)))];
const westToEast = environments.toSorted((a, b) => a.x - b.x);
/** 一关的场地原点：正门那面墙的中点，关卡向 +Z 伸展。各关的坐标都从这里算起，以后要搬到别的地方只改这里 */
export const levelSite = (id: LevelId) => ({ x: environments.find((e) => e.id === 'levels')!.x + levelOffset(id), z: 0 });

export function terrainHeight(x: number, z: number) {
  const e = environmentAt(x);
  return e.grid.at(x - e.x, z);
}
/** 离小路中线多远；没有小路则为无穷大。 */
export const pathDistance = (e: Environment, x: number, z: number) => nearPath(e.path, x, z).dist;

/** 同时到的人围成一圈 */
function gather(x: number, z: number, id: number) {
  const a = id * 2.4, px = x + Math.cos(a) * 1.6, pz = z + Math.sin(a) * 1.6;
  return { x: px, y: terrainHeight(px, pz), z: pz };
}
/** 到达某个环境时站的位置 */
export const arrival = (index: number, id: number) => gather(environments[index].x + environments[index].spawn.x, environments[index].spawn.z, id);
/** 到达某一关时站的位置：正门前的空地 */
export const levelArrival = (level: LevelId, id: number) => { const { x, z } = levelSite(level); return gather(x, z - 6, id); };

// "柱体"：水平截面为矩形或圆，底面水平，顶面可倾斜。人造物、树干和岩石都用它表示。
// 服务器碰撞和客户端渲染读同一份数据，所以看到的就是能碰到的。

/** 水平方向的位置和半尺寸 */
export interface Shape { x: number; z: number; hx: number; hz: number }

/** 地面的种类，决定脚步声。floor：人造的地面和建筑；rock：天然的岩石和岩壁；water：蹚水 */
export type Ground = 'grass' | 'forest' | 'gravel' | 'sand' | 'rock' | 'floor' | 'water';

export interface Solid {
  kind: 'box' | 'cyl' | 'ramp';
  x: number; z: number;
  y0: number; y1: number;      // 底、顶高度。ramp 的顶面沿本地 -Z 从 y0 升到 y1
  hx: number; hz: number;      // 半尺寸；cyl 用 hx 作半径
  yaw: number; cos: number; sin: number;
  color: string;
  tree?: 'fir' | 'leafy';      // 碰撞只有树干，树冠由 client/src/env/plants.ts 画
  rock?: true;                 // 仅影响渲染：画成天然岩石
  ground?: Ground;             // 踩在上面算哪种地面；省略则岩石为 rock，其余为 floor
  glass?: boolean;             // 由 关卡自己画
  /** 画面由环境自己画（写实的吊桥等，见 client/src/env/bridge.ts），不从纯色方块实例化。只影响渲染 */
  pass?: true;
  /** 护栏：不能像台阶那样直接迈上去，要跳得比它高才过得去，否则跳起来时身体会从它的上半截穿过 */
  rail?: true;
  /** 会倾斜的板：顶面和底面每米升高 gx（本地 +X）、gz（本地 +Z），侧面保持竖直。bottom、top 是水平时的高度，y0、y1 是此刻的最低、最高处。只由 map.ts 的 DoorState.setTilt 改。x、z 是支点；fixed 是固定在板上、跟着一起动的东西（护栏），支点与板相同；around 是不动、但随板换规格的东西（围栏）。都不能旋转 */
  tilt?: { gx: number; gz: number; bottom: number; top: number; x: number; z: number; fixed?: Solid[]; around?: Solid[] };
  /** 有几种规格的，各规格的位置和大小；此刻用的那种写在 x、z、hx、hz 里。画面由关卡自己画 */
  sizes?: Shape[];
}

export const solid = (kind: Solid['kind'], x: number, z: number, y0: number, y1: number, hx: number, hz: number, color: string, yaw = 0): Solid =>
  ({ kind, x, z, y0, y1, hx, hz, yaw, cos: Math.cos(yaw), sin: Math.sin(yaw), color });

/** 人造物共用的颜色 */
export const PALETTE = { yellow: '#f2c14e', red: '#e4572e', blue: '#3d6fb6', teal: '#2a9d8f', white: '#f4efe6', floor: '#94826f' };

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
  if (s.tilt) c.top = s.tilt.top + s.tilt.gx * (s.x + px - s.tilt.x) + s.tilt.gz * (s.z + pz - s.tilt.z);
  if (s.kind === 'ramp') c.top = s.y0 + (s.y1 - s.y0) * ((s.hz - pz) / (2 * s.hz));
  return c;
}

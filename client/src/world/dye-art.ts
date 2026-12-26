// 颜料的样子：每种一张贴图，包在球面上。按球面上的方向逐点计算，所以没有接缝，两极也不会挤在一起。
import * as THREE from 'three';
import { type Dye, dyeOf, type Print } from '../../../shared/world/dyes.ts';

const W = 384, H = 192, EDGE = 0.02; // EDGE：花纹边缘过渡的宽度（弧度），约一个像素
const TAU = Math.PI * 2;
type RGB = [number, number, number];
/** 单位球面上的一点；lat、lon 是纬度和经度 */
interface Spot { x: number; y: number; z: number; lat: number; lon: number }
/** 花纹：返回这一点的颜色 */
type Painter = (p: Spot, c: RGB[]) => RGB;

const mix = (a: RGB, b: RGB, k: number): RGB => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const mod = (a: number, n: number) => a - n * Math.floor(a / n);
/** 到边缘的距离（里面为负）→ 盖住多少 */
const cover = (d: number) => Math.max(0, Math.min(1, 0.5 - d / EDGE));
/** 每隔 period 一条、宽占 share 的条纹 */
const band = (v: number, period: number, share = 0.5) => (Math.abs(mod(v / period, 1) - 0.5) - share / 2) * period;

/** 把图案均匀撒在球面上。draw 收到以图案中心为原点、朝上的坐标 */
function scatter(count: number, draw: (x: number, y: number, c: RGB[], n: number) => RGB): Painter {
  const spots = Array.from({ length: count }, (_, i) => {
    const y = 1 - 2 * (i + 0.5) / count, r = Math.sqrt(1 - y * y), a = i * 2.399963, x = Math.cos(a) * r, z = Math.sin(a) * r;
    return { x, y, z, rx: z / r, rz: -x / r }; // (rx, 0, rz)：该处水平向右
  });
  return (p, c) => {
    let n = 0, best = -2;
    for (let i = 0; i < count; i++) { const s = spots[i], d = s.x * p.x + s.y * p.y + s.z * p.z; if (d > best) { best = d; n = i; } }
    const s = spots[n];
    return draw(p.x * s.rx + p.z * s.rz, p.x * s.y * s.rz + p.y * (s.z * s.rx - s.x * s.rz) - p.z * s.y * s.rx, c, n);
  };
}

function star(x: number, y: number, R: number) {
  const wedge = Math.PI / 5, a = mod(Math.atan2(x, y) + wedge, 2 * wedge) - wedge, l = Math.hypot(x, y), ix = R * 0.5 * Math.cos(wedge), iy = R * 0.5 * Math.sin(wedge);
  return ((l * Math.cos(a) - R) * iy + Math.abs(l * Math.sin(a)) * (R - ix)) / Math.hypot(iy, R - ix);
}
function heart(px: number, py: number, size: number) {
  const x = Math.abs(px) / size, y = py / size + 0.55;
  if (x + y > 1) return (Math.hypot(x - 0.25, y - 0.75) - Math.SQRT2 / 4) * size;
  const t = Math.max(x + y, 0) / 2;
  return Math.min(Math.hypot(x, y - 1), Math.hypot(x - t, y - t)) * Math.sign(x - y) * size;
}

const PRINTS: Record<Print, Painter> = {
  dots: scatter(44, (x, y, c) => mix(c[0], c[1], cover(Math.hypot(x, y) - 0.15))),
  stripes: (p, c) => mix(c[0], c[1], cover(band(p.lat, Math.PI / 7))),
  swirl: (p, c) => mix(c[0], c[1], cover(band(p.lon / TAU * 6 + p.lat * 1.1, 1) * Math.max(0.1, Math.cos(p.lat)))),
  plaid: (p, c) => {
    const round = Math.max(0.05, Math.cos(p.lat)), across = cover(band(p.lat, Math.PI / 6)), down = cover(band(p.lon, TAU / 10) * round);
    const thin = Math.max(cover(band(p.lat + Math.PI / 12, Math.PI / 6, 0.08)), cover(band(p.lon + TAU / 20, TAU / 10, 0.08) * round));
    return mix(mix(c[0], c[1], (across + down) * 0.4), c[2], thin * 0.85);
  },
  zigzag: (p, c) => mix(c[0], c[1], cover(band(p.lat + Math.abs(mod(p.lon / TAU * 10, 1) - 0.5) * 0.42, Math.PI / 7) * 0.8)),
  stars: scatter(36, (x, y, c, n) => mix(c[0], c[1], cover(star(x, y, n % 3 ? 0.22 : 0.15)))),
  hearts: scatter(36, (x, y, c) => mix(c[0], c[1], cover(heart(x, y, 0.32)))),
  flowers: scatter(30, (x, y, c) => {
    let petals = Infinity;
    for (let i = 0; i < 5; i++) { const a = i * TAU / 5; petals = Math.min(petals, Math.hypot(x - Math.sin(a) * 0.115, y - Math.cos(a) * 0.115) - 0.085); }
    return mix(mix(c[0], c[1], cover(petals)), c[2], cover(Math.hypot(x, y) - 0.065));
  }),
  cow: ({ x, y, z }, c) => mix(c[0], c[1], cover((0.75 - Math.sin(4.1 * x + 2.3 * y + 1) - Math.sin(3.7 * y - 3.1 * z + 2) - Math.sin(4.3 * z + 2.7 * x + 4)) * 0.2)),
  leopard: scatter(64, (x, y, c, n) => {
    const a = Math.atan2(y, x), size = 0.115 * (1 + 0.16 * Math.sin(a * 2 + n) + 0.1 * Math.sin(a * 3 + n * 2)), l = Math.hypot(x, y);
    const gap = 0.05 - Math.abs(Math.sin((a + n) * 1.5)) * l; // 一圈断成三段
    return mix(mix(c[0], c[2], cover(l - size)), c[1], cover(Math.max(Math.abs(l - size) - 0.03, gap)));
  }),
};

/** 渐变从上到下；两极附近留一截纯色，免得只剩中间的混色 */
const gradient: Painter = ({ y }, c) => {
  const t = Math.max(0, Math.min(1, 0.5 - y * 0.6)) * (c.length - 1), i = Math.min(c.length - 2, Math.floor(t));
  return mix(c[i], c[i + 1], t - i);
};

function draw(dye: Dye) {
  const c = dye.colors.map((s): RGB => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16)) as RGB), flat = c.length === 1;
  const w = flat ? 1 : W, h = flat ? 1 : H, data = new Uint8Array(w * h * 4), paint = dye.print ? PRINTS[dye.print] : gradient;
  for (let j = 0, n = 0; j < h; j++) for (let i = 0; i < w; i++, n += 4) { // 与 SphereGeometry 的贴图坐标对应
    const theta = (1 - (j + 0.5) / h) * Math.PI, lon = (i + 0.5) / w * TAU, r = Math.sin(theta);
    const rgb = flat ? c[0] : paint({ x: -Math.cos(lon) * r, y: Math.cos(theta), z: Math.sin(lon) * r, lat: Math.PI / 2 - theta, lon }, c);
    data[n] = rgb[0]; data[n + 1] = rgb[1]; data[n + 2] = rgb[2]; data[n + 3] = 255;
  }
  const t = new THREE.DataTexture(data, w, h);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.anisotropy = 4;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  return t;
}

const made = new Map<number, THREE.DataTexture>();
/** 某种颜料的贴图，所有人共用。0 = 纯白。纯色也用贴图，换颜色时才不用重新编译着色器 */
export function dyeTexture(n: number) {
  let t = made.get(n);
  if (!t) made.set(n, t = draw(n ? dyeOf(n) : { colors: ['#ffffff'] }));
  return t;
}

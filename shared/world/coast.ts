// 海岸：潮汐关的场景。局部坐标原点在码头（出发的小岛）中心，+Z 朝海上、朝离岸的小岛，+X 是东。
// 高度只用整数哈希和确定的公式，服务器和客户端算出的一样。水位是固定值，潮水涨落还没做。
// 不引用别的文件（terrain.ts 要用它来建网格）。
//
// 布局（米）：
//   码头岛  以 0,0 为中心，陆面约 1.65，半径约 12–15；北边给吊桥留了一块平整的岸头
//   吊桥    沿 x=0 从 z=13.5 到 z=41.5，宽 2.5 米（并排走两个人），桥面从 1.4 缓升到 2.1，中段拱起 0.35；两头各有一块同高的岸头
//   水道    中间约 19 米宽的海床深到 -5 以下，游不过去
//   小岛    以 (0,54) 为中心，台面 2.1，半径约 14；北岸有吊桥的岸头
//   崖壁    小岛南侧 z=60 的两道竖直岩崖，面朝南对着小湾；东边高 9 米，西边 4.4 米，中间留一条窄缝
//   礁石湾  崖壁南边、东西两块礁石之间的水湾；湾底西浅东深，干潮时西边露出滩
//   西礁石  顶面 3.5–4.9，能走上去；南段有石梯下到水边平台（干潮才露出水面）
//   东礁石  顶面约 3.8

/** 吊桥另一头的小岛在 z 上的中心。小岛和它南边的崖壁、礁石湾、礁石、石梯都以它为基准，桥的长短只改这一个数 */
const ISLAND_Z = 54;

export const COAST = {
  code: 1,
  /** 网格（能走的范围）半边长、格距；远处只有画面的网格 */
  half: 96, cell: 1, farHalf: 192, farCell: 4,
  water: 0,
  /** 吊桥：方向沿 z；half 是半宽；中段拱起 camber 米；碰撞用 segments 段直线坡拼出这条弧线；
   * rail 是护栏顶面高出桥面多少：要高过一个人跳起来脚能到的高度（sim.ts：跳高约 1.03，脚离护栏顶 0.05 以内就算翻上去了），单独一个人跳不出去；post 是桥头柱的高度 */
  bridge: { x: 0, from: 13.5, to: ISLAND_Z - 12.5, half: 1.25, fromY: 1.4, toY: 2.1, camber: 0.35, segments: 14, rail: 1.2, post: 1.6 },
  /** 崖壁：x 范围、朝南的崖面 z、底高、东端顶高、缝的位置 */
  wall: { x0: -11.5, x1: 11.5, z: ISLAND_Z + 6, bottom: 4.4, top: 9.0, cleft: 3.2 },
  /** 石梯：从西礁石顶（x=stairs.x，高 stairs.top）向东落到 stairs.bottomX（高 stairs.bottom），沿 z=stairs.z */
  stairs: { x: -18.5, bottomX: -13.4, z: ISLAND_Z + 9, top: 3.5, bottom: 0.1, half: 0.75 },
  /** 水边平台：石梯尽头，干潮时露出 */
  ledge: { x: -12.9, z: ISLAND_Z + 9, half: 1.1, top: 0.12 },
  bay: { x0: -11.5, x1: 11.5, z0: ISLAND_Z + 6, z1: ISLAND_Z + 22 },
  center: { x: 0, z: ISLAND_Z, r: 7, top: 2.1 },
  start: { x: 0, z: -5 },
};
export type Coast = typeof COAST;

const smooth = (a: number, b: number, v: number) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

const hash = (i: number, j: number, seed: number) => {
  let h = Math.imul(i ^ seed, 0x27d4eb2d) ^ Math.imul(j + seed * 7919, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
};
const value = (x: number, z: number, seed: number) => {
  const i = Math.floor(x), j = Math.floor(z), f = x - i, g = z - j;
  const u = f * f * (3 - 2 * f), w = g * g * (3 - 2 * g);
  const a = hash(i, j, seed), b = hash(i + 1, j, seed), c = hash(i, j + 1, seed), d = hash(i + 1, j + 1, seed);
  return a + (b - a) * u + (c - a) * w + (d - c - b + a) * u * w;
};
/** 平滑噪声 0–1 */
export const coastNoise = (x: number, z: number, seed = 0) => value(x, z, seed);
const fbm = (x: number, z: number, seed: number) => {
  let sum = 0, amp = 0.5, norm = 0;
  for (let o = 0; o < 4; o++) { sum += amp * value(x, z, seed + o * 17); norm += amp; amp *= 0.5; x *= 2.03; z *= 2.03; }
  return sum / norm;
};
/** 圆角矩形的有符号距离（内部为负） */
const rrect = (x: number, z: number, cx: number, cz: number, hx: number, hz: number, r: number) => {
  const qx = Math.abs(x - cx) - (hx - r), qz = Math.abs(z - cz) - (hz - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - r;
};
/** 礁石：d 为到礁石的距离，top 为顶面高度。边缘从 top-0.55 抬起，里面加一点起伏 */
function rockMass(x: number, z: number, d: number, top: number, c: Coast) {
  if (d > 8) return -Infinity; // 远处不算这块礁石
  const rough = (fbm(x / 3.2 + 4, z / 3.2, c.code + 33) - 0.5) * 0.22;
  return top - 0.55 + 0.55 * smooth(-1.8, 0.9, d) + rough * smooth(-1, 0.3, d);
}

/** 完整的海岸高度 */
export function coastHeight(x: number, z: number, c: Coast = COAST): number {
  const { x0, x1, z0 } = c.bay;
  // 码头岛的陆面：不规则的海岸线，往水里平缓下降
  const r0 = Math.hypot(x, z) + (value(x / 9, z / 9, c.code + 3) - 0.5) * 3.2;
  const shore = (cx: number, cz: number, top: number, r: number, seed: number) => {
    const d = Math.hypot(x - cx, z - cz) + (value(x / 9 + seed, z / 9, c.code + 3) - 0.5) * 3.2;
    return top + 0.3 * (fbm(x / 5, z / 5, c.code + seed) - 0.5) - 0.5 * smooth(r * 0.5, r, d) - 3.0 * smooth(r, r + 4.5, d);
  };
  let h = shore(0, 0, 1.85, 15.5, 0);
  // 小岛：台面 2.1，北岸接吊桥那头，半径 14
  h = Math.max(h, shore(0, c.center.z, 2.35, 14, 5));
  // 吊桥下的水道：两岸之间整条挖到深水，游不过去也绕不过去。范围跟着桥的两头走，和水道中心对称
  const b = c.bridge;
  const gap = smooth(b.from + 0.6, b.from + 2.3, z) * (1 - smooth(b.to - 2.1, b.to - 0.4, z));
  h = mix(h, -5.8 + (value(x / 7, z / 7, c.code + 9) - 0.5) * 0.6, gap);
  // 外海越来越深；从小岛到码头两个陆地中心取较近的那个算距离
  const rI = Math.hypot(x, z - c.center.z);
  const out = Math.max(Math.min(r0, rI) - 17, z > 16 ? Math.hypot(x / 1.35, z - c.center.z - 12) - 24 : -99) / 55;
  h = mix(h, -8, smooth(0.15, 1, out) * (0.75 + 0.35 * (value(x / 22, z / 22, c.code + 13) - 0.5)));

  // 西礁石（弯钩形，伸到外海）：顶面从 3.5 往西、往南略升。位置跟着小岛走
  const wz = c.center.z + 13.5;
  const westD = rrect(x, z, -16, wz, 5.5, 12, 4.2) + (fbm(x / 2.6, z / 2.6, c.code + 21) - 0.5) * 1.2;
  h = Math.max(h, rockMass(x, z, westD, 3.55 + 0.5 * smooth(-14, -21, x) + 0.9 * smooth(wz - 3.5, wz + 10.5, z), c));
  // 东礁石
  const eastD = rrect(x, z, 16, c.center.z + 14, 4.5, 10.5, 3.8) + (fbm(x / 2.6 + 9, z / 2.6, c.code + 21) - 0.5) * 1.2;
  h = Math.max(h, rockMass(x, z, eastD, 3.8 + 0.6 * smooth(c.center.z + 10, c.center.z + 24, z) - 0.5 * smooth(15, 20.5, x), c));
  // 湾底：西边浅（干潮露出滩），东边深
  const bayIn = smooth(x0, x0 + 1.5, x) * (1 - smooth(x1 - 1.5, x1, x)) * smooth(z0 - 0.3, z0 + 0.6, z) * (1 - smooth(c.bay.z1, c.bay.z1 + 3, z));
  if (bayIn > 0) h = mix(h, Math.min(h, -0.7 - 1.6 * smooth(x0 + 3, x1 - 2, x) + (value(x / 4, z / 4, c.code + 5) - 0.5) * 0.3), bayIn);

  // 崖壁：小岛南侧 z0 处的崖面朝南，两道竖直岩崖（x 在 x0–x1），中间留一条窄缝
  // 顶高从西边的 c.wall.bottom 往东升到 c.wall.top
  if (x > x0 - 1.5 && x < x1 + 1.5 && z > z0 - 8.5 && z < z0 + 1.5) {
    const inX = smooth(x0 - 0.9, x0 - 0.1, x) * (1 - smooth(x1 + 0.1, x1 + 0.9, x));
    const inZ = smooth(z0 - 7.5, z0 - 6.5, z);
    const face = smooth(z0 - 0.4, z0 + 0.1, z);
    const cleft = 1 - smooth(0.35, 0.9, Math.abs(x - c.wall.cleft));
    const top = mix(c.wall.bottom, c.wall.top, smooth(x0, x1, x)) + 0.5 * smooth(z0 - 1.5, z0 - 7, z) + (fbm(x / 2.2, z / 2.2, c.code + 55) - 0.5) * 0.35;
    const crag = (top + 3) * (1 - 0.92 * cleft) * inX * (0.08 + 0.92 * face * inZ) * inZ;
    h = Math.max(h, -3 + crag);
  }

  // 石梯：在礁石上开凿的一段直线坡，照直走就到水边平台；两侧留一点岩石包边
  const s = c.stairs, sx = (x - s.x) / (s.bottomX - s.x), sz = Math.abs(z - s.z);
  if (sx > -0.1 && sx < 1.15 && sz < s.half + 0.7) {
    const y = mix(s.top, s.bottom, Math.max(0, Math.min(1, sx)));
    h = mix(h, y, (1 - smooth(s.half - 0.1, s.half + 0.7, sz)) * smooth(-0.1, 0.0, sx) * (1 - smooth(1.0, 1.15, sx)));
  }
  // 水边平台：石梯尽头的一块小平台，干潮时露出水面
  const l = c.ledge, dl = Math.hypot(x - l.x, z - l.z);
  if (dl < l.half + 1.5) h = mix(h, l.top + (value(x / 3, z / 3, c.code + 61) - 0.5) * 0.05, 1 - smooth(l.half * 0.85, l.half + 1.3, dl));

  // 吊桥两头的岸头：桥面两头落在岸上，岸头整平到比桥面低 6 厘米：木板厚 5.5 厘米，地面再高就会从桥头的木板里冒出来。
  // 低的地方垫高，高的地方（码头岛北岸原本比桥头高十几厘米，会把桥头埋住）削平，削的部分在岸头外 2 米内缓缓接回原来的地面。
  // 垫高只垫到岸头外缘的斜坡为止：朝水那一侧桥面下面是水道，不能因为岸头把它填浅。
  // 岸头外缘 1.6：比人走得上去的坡度（sim.ts 的 MAX_SLOPE 1.2）陡，掉进水里的玩家顺着水下这段斜坡爬不上岸，只能走桥
  for (const [zc, top] of [[b.from - 0.55, b.fromY], [b.to + 0.55, b.toY]] as const) {
    const d = rrect(x, z, b.x, zc, b.half + 3.2, 1.2, 0.3);
    if (d < 2.5) {
      const flat = top - 0.06;
      h = Math.max(h, flat - Math.max(0, d) * 1.6);
      if (h > flat) h = mix(flat, h, smooth(0, 2, d));
    }
  }
  return h;
}

/** 吊桥桥面在 z 处的高度：两头的高度线性过渡，中段再加一条拱起的弧线（两头拱高为 0，和 fromY / toY 接得上） */
export function bridgeY(z: number, c: Coast = COAST) {
  const t = Math.max(0, Math.min(1, (z - c.bridge.from) / (c.bridge.to - c.bridge.from)));
  return mix(c.bridge.fromY, c.bridge.toY, t) + c.bridge.camber * 4 * t * (1 - t);
}
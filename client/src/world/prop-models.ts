// 可抓取物品的模型：圆角、半写实半卡通。大轮廓圆润饱满，细节和材质（橡胶、金属、搪瓷、布）取自真实物件。
// 全部由代码生成。朝前是 -Z，原点是碰撞球的球心。
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { TILE_SIZE } from '../../../shared/levels/fog-glass/layout.ts';
import type { PropKind, PropSpawn } from '../../../shared/world/props.ts';

/** 双手捧着小件时，手心离中线多远，按下面画的外形宽度定；球按半径算，不在这里 */
export const GRIP: Record<Exclude<PropKind, 'ball'>, number> = { torch: 0.09, radio: 0.115, kettle: 0.16, ice: 0.145, cloth: 0.13, tile: 0.165, lens: 0.08 };

const DARK = '#2b343e', CREAM = '#f4efe6', STEEL = '#c3cad0', BRASS = '#d9a441', WOOD = '#a8693c';

// ---------- 材质 ----------

/** 给高光用的一小圈假环境：上半天空、下半地面，加一块柔光。白天强、夜里没有，见 setGloss */
function studio() {
  const w = 64, h = 32, data = new Uint16Array(w * h * 4), half = THREE.DataUtils.toHalfFloat;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const up = Math.sin(((y + 0.5) / h - 0.5) * Math.PI), k = Math.max(0, up), i = (y * w + x) * 4;
    const turn = Math.abs(((x / w * 2 + 0.5) % 1) - 0.5) * 2, soft = up > 0.35 && up < 0.8 && turn < 0.3 ? 3 : 0; // 前后各一块柔光
    const c = up > 0 ? [0.85 - 0.4 * k, 0.92 - 0.25 * k, 1] : [0.3, 0.27, 0.22];
    c.forEach((v, n) => { data[i + n] = half(v + soft); });
    data[i + 3] = half(1);
  }
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.HalfFloatType);
  t.mapping = THREE.EquirectangularReflectionMapping; t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
  return t;
}

/** 织物的经纬纹，只用来起伏，不带颜色 */
function weave() {
  const n = 32, data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const over = (Math.floor(x / 8) + Math.floor(y / 8)) % 2, v = Math.sin(((over ? x : y) % 8 + 0.5) / 8 * Math.PI) * 255;
    data.set([v, v, v, 255], (y * n + x) * 4);
  }
  const t = new THREE.DataTexture(data, n, n);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true; t.needsUpdate = true;
  return t;
}

type Finish = 'gloss' | 'matte' | 'metal' | 'cloth';
const envMap = studio(), shiny: { material: THREE.MeshStandardMaterial; amount: number }[] = [];
const finish = (options: THREE.MeshStandardMaterialParameters, amount: number) => {
  const material = new THREE.MeshStandardMaterial({ envMap, ...options });
  shiny.push({ material, amount });
  return material;
};
/** 颜色都烘焙在顶点上，所有物品共用这几个材质，着色器和绘制次数才不会随物品增多 */
const FINISH: Record<Finish, THREE.MeshStandardMaterial> = {
  gloss: finish({ vertexColors: true, roughness: 0.32 }, 0.45),
  matte: finish({ vertexColors: true, roughness: 0.72 }, 0.25),
  metal: finish({ vertexColors: true, roughness: 0.26, metalness: 0.65 }, 1),
  cloth: finish({ vertexColors: true, roughness: 1, bumpMap: weave(), bumpScale: 0.7 }, 0.1),
};
/** 每帧调用。环境反射不受灯光影响，要按天色的亮度变，否则夜里会自己发亮 */
export function setGloss(brightness: number) { for (const s of shiny) s.material.envMapIntensity = s.amount * brightness; }

// ---------- 造型工具 ----------

const box = (w: number, h: number, d: number, r: number) => new RoundedBoxGeometry(w, h, d, 4, r);

/** 绕 Y 轴旋转成形。每个点是 [半径, 高度, 圆角]，从下往上写；圆角省略则是尖角 */
function lathe(points: [r: number, y: number, round?: number][], segments = 32) {
  const out: THREE.Vector2[] = [];
  points.forEach(([x, y, round = 0], i) => {
    const p = new THREE.Vector2(x, y), a = points[i - 1], b = points[i + 1];
    if (!round || !a || !b) { out.push(p); return; }
    const toA = new THREE.Vector2(a[0], a[1]).sub(p), toB = new THREE.Vector2(b[0], b[1]).sub(p);
    const from = toA.clone().setLength(Math.min(round, toA.length() * 0.49)).add(p), to = toB.clone().setLength(Math.min(round, toB.length() * 0.49)).add(p);
    for (let k = 0; k <= 6; k++) { const t = k / 6, s = 1 - t; out.push(new THREE.Vector2(s * s * from.x + 2 * s * t * p.x + t * t * to.x, s * s * from.y + 2 * s * t * p.y + t * t * to.y)); }
  });
  return new THREE.LatheGeometry(out, segments);
}

/** 沿曲线的管子，radius 按 0–1 的位置给出粗细。两端是敞开的，要藏进别的零件里 */
function tube(points: [number, number, number][], radius: (t: number) => number, segments = 24, sides = 14) {
  const path = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p))), geo = new THREE.TubeGeometry(path, segments, 1, sides);
  const p = geo.getAttribute('position'), v = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    const t = Math.floor(i / (sides + 1)) / segments;
    path.getPointAt(t, c); v.fromBufferAttribute(p, i).sub(c).multiplyScalar(radius(t)).add(c);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  return geo;
}

function roundedRect<T extends THREE.Path>(path: T, size: number, r: number) {
  const h = size / 2;
  path.moveTo(-h + r, -h); path.lineTo(h - r, -h); path.absarc(h - r, -h + r, r, -Math.PI / 2, 0, false);
  path.lineTo(h, h - r); path.absarc(h - r, h - r, r, 0, Math.PI / 2, false);
  path.lineTo(-h + r, h); path.absarc(-h + r, h - r, r, Math.PI / 2, Math.PI, false);
  path.lineTo(-h, -h + r); path.absarc(-h + r, -h + r, r, Math.PI, Math.PI * 1.5, false);
  return path;
}

/** 由一圈圈的点连成曲面。每圈点数相同，末点与首点重合 */
function skin(rings: number, sides: number, at: (ring: number, side: number, out: THREE.Vector3) => void, uv: (ring: number, side: number) => [number, number]) {
  const position: number[] = [], uvs: number[] = [], index: number[] = [], v = new THREE.Vector3();
  for (let i = 0; i <= rings; i++) for (let j = 0; j <= sides; j++) {
    at(i, j, v); position.push(v.x, v.y, v.z); uvs.push(...uv(i, j));
    if (i < rings && j < sides) { const a = i * (sides + 1) + j, b = a + sides + 1; index.push(a, b, a + 1, b, b + 1, a + 1); }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(index); geo.computeVertexNormals();
  // 首尾重合的点各算各的法线会露出一条缝，取平均
  const n = geo.getAttribute('normal'), a = new THREE.Vector3(), b = new THREE.Vector3();
  for (let i = 0; i <= rings; i++) {
    const s = i * (sides + 1), e = s + sides;
    a.fromBufferAttribute(n, s).add(b.fromBufferAttribute(n, e)).normalize();
    n.setXYZ(s, a.x, a.y, a.z); n.setXYZ(e, a.x, a.y, a.z);
  }
  return geo;
}

const paint = (geo: THREE.BufferGeometry, color: (i: number, out: THREE.Color) => void) => {
  const n = geo.getAttribute('position').count, data = new Float32Array(n * 3), c = new THREE.Color();
  for (let i = 0; i < n; i++) { color(i, c); c.toArray(data, i * 3); }
  geo.setAttribute('color', new THREE.BufferAttribute(data, 3));
  return geo;
};

/** 收集一件物品的零件，同一种材质的合并成一个网格 */
class Kit {
  readonly root = new THREE.Group();
  private parts = new Map<Finish, THREE.BufferGeometry[]>();
  /** color 省略时用几何体自带的顶点颜色 */
  add(geo: THREE.BufferGeometry, kind: Finish, color?: string, x = 0, y = 0, z = 0) {
    geo.translate(x, y, z);
    if (color) { const c = new THREE.Color(color); paint(geo, (_, out) => out.copy(c)); }
    const list = this.parts.get(kind) ?? [];
    list.push(geo.index ? geo.toNonIndexed() : geo); this.parts.set(kind, list);
  }
  /** 单独的网格：发光、透明等不能合并的 */
  mesh(geo: THREE.BufferGeometry, material: THREE.Material) {
    const m = new THREE.Mesh(geo, material);
    m.castShadow = m.receiveShadow = true;
    this.root.add(m);
    return m;
  }
  build() {
    for (const [kind, list] of this.parts) {
      for (const g of list) for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(name)) g.deleteAttribute(name);
      this.mesh(mergeGeometries(list), FINISH[kind]);
    }
    return this.root;
  }
}

// ---------- 各种物品 ----------

/** 充气皮球：两头是另一种颜色的圆帽，中间六片，接缝处凹下去。滚起来看得出在转 */
function ball(kit: Kit, r: number, color: string) {
  const near = [-1.6, -1, -0.6, -0.3, 0, 0.3, 0.6, 1, 1.6], W = 0.05, CAP = 0.62, PANELS = 6;
  // 接缝附近的网格加密，凹槽和换色的边缘才干净
  const thetas = new Set<number>(), turns: number[] = [];
  for (let i = 0; i <= 8; i++) { thetas.add(CAP * i / 9); thetas.add(Math.PI - CAP * i / 9); }
  for (let i = 1; i < 16; i++) thetas.add(CAP + (Math.PI - 2 * CAP) * i / 16);
  for (const k of near) { thetas.add(CAP + k * W); thetas.add(Math.PI - CAP + k * W); }
  const step = Math.PI * 2 / PANELS;
  for (let p = 0; p < PANELS; p++) { for (const k of near) turns.push(p * step + k * W); for (let i = 1; i < 8; i++) turns.push(p * step + 1.6 * W + (step - 3.2 * W) * i / 8); }
  const rows = [...thetas].sort((a, b) => a - b), cols = turns.sort((a, b) => a - b); cols.push(cols[0] + Math.PI * 2);
  const groove = (i: number, j: number) => {
    const t = rows[i], edge = Math.min(Math.abs(t - CAP), Math.abs(t - Math.PI + CAP));
    const seam = t > CAP && t < Math.PI - CAP ? Math.abs(cols[j] - Math.round(cols[j] / step) * step) * Math.sin(t) : 9;
    return Math.exp(-((Math.min(edge, seam) / (W * 0.5)) ** 2));
  };
  const geo = skin(rows.length - 1, cols.length - 1, (i, j, v) => v.setFromSphericalCoords(r * (1 - 0.028 * groove(i, j)), rows[i], cols[j]), (i, j) => [j, i]);
  const main = new THREE.Color(color), cap = new THREE.Color(color === CREAM ? '#e4572e' : CREAM), line = new THREE.Color(DARK), n = cols.length;
  paint(geo, (k, c) => { const i = Math.floor(k / n), t = rows[i]; c.copy(t < CAP || t > Math.PI - CAP ? cap : main).lerp(line, 0.6 * groove(i, k % n)); });
  kit.add(geo, 'matte');
  for (const s of [-1, 1]) kit.add(new THREE.SphereGeometry(r * 0.07, 16, 8).scale(1, 0.35, 1), 'matte', DARK, 0, s * r * 0.995, 0); // 气嘴
}

/** 绕 Y 轴做好的零件放倒，原来的上方朝前 */
const forward = (geo: THREE.BufferGeometry) => geo.rotateX(-Math.PI / 2);

function torch(kit: Kit, color: string, glow: THREE.Material) {
  kit.add(forward(lathe([[0, -0.165], [0.046, -0.165, 0.02], [0.046, 0.045, 0.03], [0.096, 0.105, 0.03], [0.096, 0.15]])), 'gloss', color);
  const ribs: [number, number, number][] = [];
  for (let i = 0; i < 6; i++) { const y = -0.125 + i * 0.022; ribs.push([0.047, y, 0.002], [0.054, y + 0.003, 0.005], [0.054, y + 0.017, 0.005], [0.047, y + 0.02, 0.002]); }
  kit.add(forward(lathe(ribs)), 'matte', DARK);
  kit.add(forward(lathe([[0, -0.19], [0.05, -0.19, 0.018], [0.05, -0.15, 0.008], [0.04, -0.15]])), 'matte', DARK);
  kit.add(forward(lathe([[0.09, 0.128], [0.105, 0.128, 0.01], [0.105, 0.178, 0.014], [0.084, 0.178, 0.008], [0.082, 0.158]])), 'matte', DARK);
  kit.add(forward(lathe([[0.097, 0.112], [0.1, 0.112, 0.003], [0.1, 0.126, 0.003], [0.097, 0.126]])), 'metal', STEEL);
  kit.add(box(0.032, 0.022, 0.06, 0.01), 'matte', DARK, 0, 0.05, 0.0);
  kit.add(box(0.02, 0.016, 0.026, 0.007), 'gloss', CREAM, 0, 0.062, -0.008);
  // 反光碗和灯泡一起亮
  kit.mesh(mergeGeometries([
    forward(lathe([[0.085, 0.166], [0.06, 0.135, 0.02], [0.018, 0.118], [0, 0.118]])).toNonIndexed(),
    new THREE.SphereGeometry(0.022, 16, 12).translate(0, 0, -0.135).toNonIndexed(),
  ]), glow).receiveShadow = false;
}

function radio(kit: Kit, color: string, glow: THREE.Material) {
  kit.add(box(0.15, 0.25, 0.082, 0.03), 'gloss', color, 0, -0.022, 0);
  kit.add(box(0.158, 0.06, 0.09, 0.028), 'matte', DARK, 0, -0.12, 0); // 防摔的胶底
  kit.add(box(0.118, 0.17, 0.02, 0.009), 'matte', CREAM, 0, 0.004, 0.036);
  kit.add(box(0.094, 0.048, 0.012, 0.005), 'matte', DARK, 0, 0.05, 0.043);
  kit.add(box(0.08, 0.034, 0.008, 0.0035), 'gloss', '#7fb8a4', 0, 0.05, 0.0475); // 屏幕
  for (let i = 0; i < 5; i++) kit.add(box(0.084 - Math.abs(i - 2) * 0.008, 0.008, 0.008, 0.0035), 'matte', DARK, 0, 0.006 - i * 0.015, 0.045); // 喇叭
  kit.add(box(0.016, 0.07, 0.04, 0.007), 'matte', DARK, -0.074, 0.02, 0); // 通话键
  kit.add(box(0.044, 0.1, 0.012, 0.005), 'metal', STEEL, 0, 0.005, -0.052); // 背夹
  kit.add(box(0.03, 0.022, 0.024, 0.006), 'metal', STEEL, 0, 0.05, -0.045);
  kit.add(lathe([[0.019, 0.095], [0.019, 0.128, 0.006], [0.012, 0.132, 0.004], [0.012, 0.29, 0.011], [0, 0.29]], 20), 'matte', DARK, 0.045);
  const knob = lathe([[0.02, 0.095], [0.02, 0.127, 0.006], [0, 0.127]], 40), p = knob.getAttribute('position');
  for (let i = 0; i < p.count; i++) if (p.getY(i) < 0.12) { const k = 1 + 0.06 * Math.cos(Math.atan2(p.getZ(i), p.getX(i)) * 10); p.setXYZ(i, p.getX(i) * k, p.getY(i), p.getZ(i) * k); }
  knob.computeVertexNormals();
  kit.add(knob, 'matte', DARK, -0.045);
  kit.mesh(new THREE.SphereGeometry(0.014, 16, 12).translate(0, 0.105, 0), glow);
}

/** 搪瓷水壶：深色包边，木提手，弯嘴朝前 */
function kettle(kit: Kit, color: string) {
  kit.add(lathe([[0, -0.134], [0.112, -0.134, 0.02], [0.128, -0.07, 0.06], [0.088, 0.05, 0.03], [0.074, 0.058]], 40), 'gloss', color);
  kit.add(lathe([[0, -0.14], [0.108, -0.14, 0.006], [0.116, -0.122, 0.006], [0.1, -0.12]], 40), 'matte', DARK);
  kit.add(lathe([[0.07, 0.05], [0.084, 0.05, 0.005], [0.084, 0.063, 0.005], [0.07, 0.063]], 40), 'matte', DARK);
  kit.add(lathe([[0.076, 0.06], [0.072, 0.072, 0.012], [0.02, 0.09, 0.02], [0, 0.09]], 40), 'gloss', color);
  kit.add(lathe([[0.008, 0.085], [0.009, 0.096, 0.004], [0.02, 0.104, 0.008], [0.017, 0.122, 0.01], [0, 0.122]], 20), 'matte', WOOD);
  kit.add(tube([[0, -0.06, -0.09], [0, -0.045, -0.135], [0, 0.01, -0.165], [0, 0.066, -0.198]], (t) => 0.034 - 0.018 * t), 'gloss', color);
  kit.add(new THREE.TorusGeometry(0.0155, 0.005, 10, 20).rotateX(Math.PI / 2 - 0.5), 'matte', DARK, 0, 0.066, -0.198);
  kit.add(new THREE.CircleGeometry(0.0155, 16).rotateX(-Math.PI / 2 - 0.5), 'matte', '#11161b', 0, 0.064, -0.197); // 壶嘴里是黑的
  const arch = (a: number, b: number) => Array.from({ length: 9 }, (_, i): [number, number, number] => { const t = a + (b - a) * i / 8; return [0, 0.045 + 0.145 * Math.sin(t), 0.098 * Math.cos(t)]; });
  kit.add(tube(arch(0, Math.PI), () => 0.0075, 32, 10), 'metal', STEEL);
  kit.add(tube(arch(0.95, Math.PI - 0.95), (t) => 0.0165 * Math.sqrt(Math.max(0.02, 1 - (2 * t - 1) ** 6)), 28), 'matte', WOOD);
  for (const s of [-1, 1]) kit.add(new THREE.SphereGeometry(0.017, 16, 12), 'metal', STEEL, 0, 0.042, s * 0.096);
}

/** 几块化圆了棱角的冰冻在一起，里面透着白芯 */
function ice(kit: Kit, color: string) {
  const chunk = (size: number, seed: number) => {
    const g = new THREE.BoxGeometry(1, 1, 1, 12, 12, 12), p = g.getAttribute('position'), v = new THREE.Vector3();
    const n = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) { // 超椭球：介于方块和球之间
      v.fromBufferAttribute(p, i).multiplyScalar(2);
      const k = (Math.abs(v.x) ** 5 + Math.abs(v.y) ** 5 + Math.abs(v.z) ** 5) ** (-1 / 5); v.multiplyScalar(k);
      const normal = new THREE.Vector3(Math.sign(v.x) * v.x ** 4, Math.sign(v.y) * v.y ** 4, Math.sign(v.z) * v.z ** 4).normalize();
      const w = 2.6, melt = Math.sin(v.x * w + seed) * Math.sin(v.y * w + seed * 2) * Math.sin(v.z * w + seed * 3);
      normal.x -= 0.25 * Math.cos(v.x * w + seed); normal.y -= 0.25 * Math.cos(v.y * w + seed * 2); normal.z -= 0.25 * Math.cos(v.z * w + seed * 3); // 高光跟着起伏走
      normal.normalize().toArray(n, i * 3);
      v.multiplyScalar(size / 2 * (1 + 0.07 * melt)); p.setXYZ(i, v.x, v.y, v.z);
    }
    g.setAttribute('normal', new THREE.BufferAttribute(n, 3));
    return g;
  };
  const shell = mergeGeometries([
    chunk(0.19, 1).scale(1.05, 0.9, 1).rotateY(0.3).translate(-0.01, -0.054, 0),
    chunk(0.125, 2).rotateZ(0.25).rotateY(-0.5).translate(0.015, 0.075, 0.012),
    chunk(0.085, 4).rotateY(0.8).translate(0.075, -0.097, 0.085),
  ]);
  const core = new THREE.MeshLambertMaterial({ color: '#ffffff', emissive: '#9fdcff', emissiveIntensity: 0.25 });
  kit.mesh(mergeGeometries([chunk(0.1, 3).rotateY(0.6).translate(-0.01, -0.05, 0), chunk(0.055, 5).translate(0.015, 0.072, 0.012)]), core).castShadow = false;
  kit.mesh(shell, finish({ color, emissive: '#5fb4e6', emissiveIntensity: 0.22, roughness: 0.12, transparent: true, opacity: 0.72 }, 0.8));
}

/** 叠了三层的毛巾：一条厚布沿 S 形折起来，两侧有浅色条纹 */
function cloth(kit: Kit, color: string) {
  const T = 0.034, GAP = 0.037, HALF = 0.062, W = 0.112, path = new THREE.CurvePath<THREE.Vector3>(), y0 = -0.1 + T / 2;
  const p = (y: number, z: number) => new THREE.Vector3(0, y0 + y, z);
  path.add(new THREE.LineCurve3(p(0, HALF), p(0, -HALF)));
  path.add(new THREE.CubicBezierCurve3(p(0, -HALF), p(0, -HALF - 0.025), p(GAP, -HALF - 0.025), p(GAP, -HALF)));
  path.add(new THREE.LineCurve3(p(GAP, -HALF), p(GAP, HALF)));
  path.add(new THREE.CubicBezierCurve3(p(GAP, HALF), p(GAP, HALF + 0.025), p(2 * GAP, HALF + 0.025), p(2 * GAP, HALF)));
  path.add(new THREE.LineCurve3(p(2 * GAP, HALF), p(2 * GAP, -HALF - 0.008)));
  const RINGS = 90, FLAT = 36, ROUND = 8, sides = 2 * (FLAT + ROUND), at = new THREE.Vector3(), dir = new THREE.Vector3(), outline: [number, number][] = [];
  for (const s of [1, -1]) { // 截面：两条长边加两个半圆
    for (let i = 0; i < FLAT; i++) outline.push([s * (-W + 2 * W * i / FLAT), s]);
    for (let i = 0; i < ROUND; i++) { const a = Math.PI * i / ROUND; outline.push([s * (W + Math.sin(a) * T * 0.5), s * Math.cos(a)]); }
  }
  outline.push(outline[0]);
  const geo = skin(RINGS, sides, (i, j, v) => {
    const t = i / RINGS, end = Math.min(i, RINGS - i), k = end < 4 ? Math.sqrt(1 - (1 - end / 4) ** 2) : 1; // 两头收圆
    path.getPointAt(t, at); path.getTangentAt(t, dir);
    const [x, side] = outline[j], lift = side * T / 2 * k;
    const wave = 0.0035 * Math.sin(x * 38 + t * 9) * (0.3 + t); // 越往上越不平整
    v.set(x * (1 + 0.02 * Math.sin(t * 21)) * (0.94 + 0.06 * k), at.y + dir.z * lift + wave, at.z - dir.y * lift);
  }, (i, j) => [outline[j][0] * 60, i / RINGS * 32]);
  const main = new THREE.Color(color), stripe = new THREE.Color(CREAM);
  paint(geo, (k, c) => { const x = Math.abs(outline[k % (sides + 1)][0]); c.copy((x > 0.062 && x < 0.07) || (x > 0.08 && x < 0.1) ? stripe : main); });
  kit.add(geo, 'cloth');
}

/** 图案牌：圆角边框嵌着一块浅色的板，两面一样 */
function tile(kit: Kit, color: string, face: THREE.Material) {
  const bevel = 0.009, frame = roundedRect(new THREE.Shape(), TILE_SIZE, 0.045), size = TILE_SIZE - 0.04;
  frame.holes.push(roundedRect(new THREE.Path(), TILE_SIZE - 0.064, 0.026));
  const depth = 0.052 - bevel * 2, geo = new THREE.ExtrudeGeometry(frame, { depth, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 4, curveSegments: 8 });
  kit.add(toCreasedNormals(geo, 0.6), 'gloss', color, 0, 0, -depth / 2);
  kit.mesh(new THREE.PlaneGeometry(size, size).translate(0, 0, 0.016), face); // 只有 +Z 一面有图案
  kit.add(new THREE.PlaneGeometry(size, size).rotateY(Math.PI), 'gloss', color, 0, 0, -0.016); // 背面和边框同色
}

/** 上下一样粗的直筒，两头是玻璃，中间包着防滑的皮 */
function lens(kit: Kit, color: string) {
  kit.add(forward(lathe([[0.066, -0.13], [0.066, 0.13]])), 'gloss', color);
  kit.add(forward(lathe([[0.066, -0.05], [0.0705, -0.05, 0.004], [0.0705, 0.05, 0.004], [0.066, 0.05]])), 'matte', WOOD);
  for (const s of [-1, 1]) {
    const flip = (g: THREE.BufferGeometry) => (s < 0 ? g.rotateY(Math.PI) : g);
    kit.add(flip(forward(lathe([[0.066, 0.056], [0.071, 0.056, 0.004], [0.071, 0.068, 0.004], [0.066, 0.068]]))), 'metal', BRASS);
    kit.add(flip(forward(lathe([[0.066, 0.104], [0.076, 0.104, 0.007], [0.076, 0.146, 0.01], [0.058, 0.146, 0.006], [0.056, 0.13]]))), 'metal', BRASS);
    kit.add(flip(forward(lathe([[0.058, 0.13], [0.04, 0.137, 0.02], [0, 0.14]]))), 'gloss', '#8fd0ee'); // 微微鼓起的镜片
  }
}

export interface PropModel { root: THREE.Group; glow?: THREE.MeshLambertMaterial; face?: THREE.MeshStandardMaterial; /** 外形最低处比碰撞球底高出多少 */ gap: number }

export function buildProp({ kind, r, color }: PropSpawn): PropModel {
  const kit = new Kit(), model: Omit<PropModel, 'root' | 'gap'> = {};
  if (kind === 'ball') ball(kit, r, color);
  else if (kind === 'kettle') kettle(kit, color);
  else if (kind === 'ice') ice(kit, color);
  else if (kind === 'cloth') cloth(kit, color);
  else if (kind === 'lens') lens(kit, color);
  else if (kind === 'tile') tile(kit, color, model.face = finish({ roughness: 0.8 }, 0.15));
  else if (kind === 'torch') torch(kit, color, model.glow = new THREE.MeshLambertMaterial({ color: '#fff6d8', emissive: '#fff1c0', emissiveIntensity: 0 }));
  else radio(kit, color, model.glow = new THREE.MeshLambertMaterial({ color: '#7a2b20', emissive: '#ff3b1f', emissiveIntensity: 0 }));
  const root = kit.build();
  return { root, ...model, gap: kind === 'ball' ? 0 : Math.max(0, new THREE.Box3().setFromObject(root).min.y + r) };
}

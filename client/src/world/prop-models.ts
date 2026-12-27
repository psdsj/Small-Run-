// 可抓取物品的模型：偏写实，略带卡通。比例和结构照真实物件来，棱角只倒小圆角；细节和材质（橡胶、金属、搪瓷、布）取自真实物件。
// 全部由代码生成。朝前是 -Z，原点是碰撞球的球心。
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { TILE_SIZE } from '../../../shared/levels/fog-glass/layout.ts';
import { dyeTexture } from './dye-art.ts';
import type { PropKind, PropSpawn } from '../../../shared/world/props.ts';

/** 双手捧着小件时，手心离中线多远，按下面画的外形宽度定；球按半径算，不在这里 */
export const GRIP: Record<Exclude<PropKind, 'ball'>, number> = { torch: 0.085, radio: 0.112, kettle: 0.16, ice: 0.145, cloth: 0.13, tile: 0.165, lens: 0.08, brush: 0.045, plate: 0.165, mic: 0.165 };

const DARK = '#24282c', GREY = '#4a5157', CREAM = '#ece5d6', STEEL = '#c3c7ca', BRASS = '#c2974a', WOOD = '#8a5a35', LEATHER = '#5d3d2a';
/** 颜料笔干净时的刷毛 */
export const BRISTLE = CREAM;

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
/** 用旧了的表面：颜色深浅和光滑程度略有不均。按物体自身坐标算，不需要贴图 */
const worn = (material: THREE.MeshStandardMaterial) => {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vSpot;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvSpot = position;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vSpot;
float spotHash(vec3 p) { p = fract(p * 0.3183 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float spots(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(spotHash(i), spotHash(i + vec3(1, 0, 0)), f.x), mix(spotHash(i + vec3(0, 1, 0)), spotHash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(spotHash(i + vec3(0, 0, 1)), spotHash(i + vec3(1, 0, 1)), f.x), mix(spotHash(i + vec3(0, 1, 1)), spotHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}`)
      .replace('#include <color_fragment>', '#include <color_fragment>\nfloat spot = spots(vSpot * 22.0) * 0.65 + spots(vSpot * 90.0) * 0.35;\ndiffuseColor.rgb *= 0.86 + 0.22 * spot;')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor * (0.7 + 0.6 * spot), 0.05, 1.0);');
  };
  return material;
};
/** 颜色都烘焙在顶点上，所有物品共用这几个材质，着色器和绘制次数才不会随物品增多 */
const FINISH: Record<Finish, THREE.MeshStandardMaterial> = {
  gloss: worn(finish({ vertexColors: true, roughness: 0.38 }, 0.4)),
  matte: worn(finish({ vertexColors: true, roughness: 0.78 }, 0.2)),
  metal: worn(finish({ vertexColors: true, roughness: 0.3, metalness: 0.8 }, 1)),
  cloth: finish({ vertexColors: true, roughness: 1, bumpMap: weave(), bumpScale: 0.35 }, 0.1),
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

/** 充气皮球：两头是另一种颜色的小圆片，中间八片，接缝是细凹槽。滚起来看得出在转 */
function ball(kit: Kit, r: number, color: string) {
  const near = [-1.6, -1, -0.6, -0.3, 0, 0.3, 0.6, 1, 1.6], W = 0.026, CAP = 0.36, PANELS = 8;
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
  const geo = skin(rows.length - 1, cols.length - 1, (i, j, v) => v.setFromSphericalCoords(r * (1 - 0.016 * groove(i, j)), rows[i], cols[j]), (i, j) => [j, i]);
  const main = new THREE.Color(color), cap = new THREE.Color(color === '#f4efe6' ? '#e4572e' : CREAM), line = new THREE.Color(DARK), n = cols.length;
  paint(geo, (k, c) => { const i = Math.floor(k / n), t = rows[i]; c.copy(t < CAP || t > Math.PI - CAP ? cap : main).lerp(line, 0.6 * groove(i, k % n)); });
  kit.add(geo, 'matte');
  for (const s of [-1, 1]) kit.add(new THREE.SphereGeometry(r * 0.04, 16, 8).scale(1, 0.25, 1), 'matte', DARK, 0, s * r * 0.995, 0); // 气嘴
}

/** 绕 Y 轴做好的零件放倒，原来的上方朝前 */
const forward = (geo: THREE.BufferGeometry) => geo.rotateX(-Math.PI / 2);

function torch(kit: Kit, color: string, glow: THREE.Material) {
  kit.add(forward(lathe([[0, -0.165], [0.044, -0.165], [0.044, 0.045, 0.012], [0.056, 0.06, 0.006], [0.088, 0.108, 0.01], [0.088, 0.14]], 40)), 'gloss', color);
  const ribs: [number, number, number][] = [];
  for (let i = 0; i < 12; i++) { const y = -0.13 + i * 0.012; ribs.push([0.0455, y, 0.0008], [0.0495, y + 0.002, 0.0015], [0.0495, y + 0.009, 0.0015], [0.0455, y + 0.011, 0.0008]); }
  kit.add(forward(lathe(ribs, 40)), 'matte', DARK);
  kit.add(forward(lathe([[0, -0.19], [0.047, -0.19, 0.005], [0.047, -0.152, 0.003], [0.04, -0.152]], 40)), 'matte', DARK);
  kit.add(forward(lathe([[0.043, -0.15], [0.0465, -0.15, 0.001], [0.0465, -0.144, 0.001], [0.043, -0.144]], 40)), 'metal', STEEL);
  kit.add(forward(lathe([[0.086, 0.126], [0.095, 0.126, 0.003], [0.095, 0.176, 0.004], [0.084, 0.176, 0.002], [0.082, 0.158]], 40)), 'matte', DARK);
  kit.add(forward(lathe([[0.086, 0.117], [0.0915, 0.117, 0.001], [0.0915, 0.125, 0.001], [0.086, 0.125]], 40)), 'metal', STEEL);
  for (let i = 0; i < 12; i++) kit.add(box(0.012, 0.005, 0.034, 0.002).translate(0, 0.0955, -0.15).rotateZ(i * Math.PI / 6), 'matte', DARK); // 灯头上的防滑棱
  kit.add(box(0.026, 0.014, 0.052, 0.003), 'matte', DARK, 0, 0.048, -0.032);
  kit.add(box(0.015, 0.009, 0.02, 0.002), 'gloss', GREY, 0, 0.057, -0.038);
  // 反光碗和灯泡一起亮
  kit.mesh(mergeGeometries([
    forward(lathe([[0.085, 0.166], [0.06, 0.135, 0.02], [0.018, 0.112], [0, 0.112]], 40)).toNonIndexed(),
    new THREE.SphereGeometry(0.013, 16, 12).scale(1, 1, 1.4).translate(0, 0, -0.125).toNonIndexed(),
  ]), glow).receiveShadow = false;
}

function radio(kit: Kit, color: string, glow: THREE.Material) {
  kit.add(box(0.146, 0.246, 0.072, 0.01), 'gloss', color, 0, -0.022, 0);
  kit.add(box(0.152, 0.034, 0.078, 0.009), 'matte', DARK, 0, -0.132, 0); // 防摔的胶底
  kit.add(box(0.1475, 0.003, 0.0735, 0.001), 'matte', DARK, 0, 0.082, 0); // 上下壳的合缝
  kit.add(box(0.12, 0.18, 0.01, 0.003), 'matte', GREY, 0, -0.016, 0.034);
  kit.add(box(0.096, 0.044, 0.006, 0.002), 'matte', DARK, 0, 0.042, 0.038);
  kit.add(box(0.082, 0.032, 0.003, 0.001), 'gloss', '#8fa28a', 0, 0.042, 0.0405); // 屏幕
  for (let i = 0; i < 3; i++) kit.add(box(0.024, 0.01, 0.006, 0.002), 'matte', DARK, (i - 1) * 0.034, 0.006, 0.039); // 按键
  for (let i = 0; i < 8; i++) kit.add(box(0.084, 0.0045, 0.004, 0.0012), 'matte', DARK, 0, -0.018 - i * 0.0095, 0.038); // 喇叭
  for (const x of [-0.053, 0.053]) for (const y of [0.066, -0.098]) kit.add(new THREE.CylinderGeometry(0.0035, 0.0035, 0.003, 12).rotateX(Math.PI / 2), 'metal', STEEL, x, y, 0.039); // 螺丝
  kit.add(box(0.01, 0.062, 0.034, 0.003), 'matte', DARK, -0.073, 0.02, 0); // 通话键
  kit.add(box(0.04, 0.1, 0.004, 0.0015), 'metal', STEEL, 0, 0.0, -0.047); // 背夹
  kit.add(box(0.03, 0.02, 0.014, 0.002), 'metal', STEEL, 0, 0.042, -0.04);
  kit.add(lathe([[0.015, 0.095], [0.015, 0.122, 0.002], [0.0095, 0.128, 0.002], [0.0075, 0.29, 0.004], [0, 0.29]], 24), 'matte', DARK, 0.045);
  const knob = lathe([[0.017, 0.095], [0.017, 0.121, 0.002], [0, 0.121]], 96), p = knob.getAttribute('position');
  for (let i = 0; i < p.count; i++) if (p.getY(i) < 0.119) { const k = 1 + 0.035 * Math.cos(Math.atan2(p.getZ(i), p.getX(i)) * 16); p.setXYZ(i, p.getX(i) * k, p.getY(i), p.getZ(i) * k); }
  knob.computeVertexNormals();
  kit.add(knob, 'matte', DARK, -0.045);
  kit.mesh(new THREE.SphereGeometry(0.008, 16, 12).translate(0, 0.102, 0), glow);
}

/** 广播器：台式的大对讲机，一个大喇叭，顶上有提手和粗天线 */
function mic(kit: Kit, color: string, glow: THREE.Material) {
  kit.add(box(0.3, 0.2, 0.13, 0.01), 'gloss', color, 0, -0.045, 0);
  kit.add(box(0.306, 0.028, 0.136, 0.008), 'matte', DARK, 0, -0.15, 0); // 胶底
  kit.add(box(0.302, 0.003, 0.132, 0.001), 'matte', DARK, 0, 0.03, 0); // 上下壳的合缝
  kit.add(new THREE.CylinderGeometry(0.074, 0.074, 0.008, 48).rotateX(Math.PI / 2), 'matte', GREY, -0.055, -0.05, 0.067); // 喇叭
  for (let i = 0; i < 9; i++) { const y = (i - 4) * 0.0145; kit.add(box(2 * Math.sqrt(0.066 ** 2 - y * y), 0.006, 0.004, 0.0012), 'matte', DARK, -0.055, -0.05 + y, 0.072); }
  kit.add(box(0.084, 0.044, 0.006, 0.002), 'matte', DARK, 0.085, 0.0, 0.066);
  kit.add(box(0.072, 0.032, 0.003, 0.001), 'gloss', '#8fa28a', 0.085, 0.0, 0.0695); // 屏幕
  for (const x of [0.063, 0.107]) kit.add(new THREE.CylinderGeometry(0.015, 0.017, 0.018, 32).rotateX(Math.PI / 2), 'matte', DARK, x, -0.062, 0.073); // 旋钮
  kit.add(box(0.075, 0.022, 0.012, 0.003), 'matte', CREAM, 0.085, -0.108, 0.069); // 通话键
  for (const x of [-0.137, 0.137]) for (const y of [0.018, -0.125]) kit.add(new THREE.CylinderGeometry(0.004, 0.004, 0.003, 12).rotateX(Math.PI / 2), 'metal', STEEL, x, y, 0.066); // 螺丝
  for (const x of [-0.1, 0.06]) kit.add(box(0.016, 0.05, 0.02, 0.003), 'metal', STEEL, x, 0.075, 0);
  kit.add(box(0.19, 0.022, 0.028, 0.006), 'matte', DARK, -0.02, 0.105, 0); // 提手
  kit.add(lathe([[0.017, 0.05], [0.017, 0.075, 0.002], [0.01, 0.082, 0.002], [0.008, 0.3, 0.004], [0, 0.3]], 24), 'matte', DARK, 0.125);
  kit.mesh(new THREE.SphereGeometry(0.009, 16, 12).translate(0.127, 0.018, 0.066), glow);
}

/** 搪瓷水壶：深色包边，木提手，弯嘴朝前 */
function kettle(kit: Kit, color: string) {
  kit.add(lathe([[0, -0.137], [0.118, -0.137, 0.008], [0.124, -0.1, 0.03], [0.112, 0.0, 0.05], [0.084, 0.046, 0.014], [0.076, 0.052]], 48), 'gloss', color);
  kit.add(lathe([[0, -0.14], [0.117, -0.14, 0.002], [0.1205, -0.131, 0.002], [0.11, -0.13]], 48), 'matte', DARK);
  kit.add(lathe([[0.072, 0.048], [0.0815, 0.048, 0.0015], [0.0815, 0.054, 0.0015], [0.072, 0.054]], 48), 'matte', DARK);
  kit.add(lathe([[0.077, 0.053], [0.077, 0.058, 0.002], [0.066, 0.064, 0.006], [0.018, 0.078, 0.01], [0, 0.078]], 48), 'gloss', color);
  kit.add(lathe([[0.012, 0.074], [0.012, 0.081, 0.001], [0.006, 0.082, 0.001], [0.006, 0.089]], 20), 'metal', STEEL);
  kit.add(lathe([[0.007, 0.087], [0.016, 0.094, 0.004], [0.0155, 0.108, 0.005], [0, 0.109]], 24), 'matte', WOOD);
  kit.add(tube([[0, -0.065, -0.095], [0, -0.05, -0.132], [0, 0.005, -0.16], [0, 0.056, -0.2]], (t) => 0.029 - 0.016 * t, 28, 20), 'gloss', color);
  kit.add(new THREE.TorusGeometry(0.0132, 0.0022, 10, 24).rotateX(Math.PI / 2 - 0.6), 'matte', DARK, 0, 0.056, -0.2);
  kit.add(new THREE.CircleGeometry(0.013, 20).rotateX(-Math.PI / 2 - 0.6), 'matte', '#0e1012', 0, 0.0555, -0.1997); // 壶嘴里是黑的
  const arch = (a: number, b: number) => Array.from({ length: 9 }, (_, i): [number, number, number] => { const t = a + (b - a) * i / 8; return [0, 0.03 + 0.15 * Math.sin(t) ** 0.8, 0.1 * Math.cos(t)]; });
  kit.add(tube(arch(0.001, Math.PI - 0.001), () => 0.0045, 40, 10), 'metal', STEEL);
  kit.add(tube(arch(1.0, Math.PI - 1.0), (t) => 0.0115 * Math.sqrt(Math.max(0.05, 1 - (2 * t - 1) ** 14)), 40), 'matte', WOOD);
  for (const s of [-1, 1]) { // 提手的耳片和铆钉
    kit.add(box(0.024, 0.03, 0.008, 0.002).rotateX(-s * 0.35), 'metal', STEEL, 0, 0.024, s * 0.1);
    kit.add(new THREE.SphereGeometry(0.0055, 12, 8), 'metal', STEEL, 0, 0.022, s * 0.105);
  }
}

/** 几块刚开始化的冰冻在一起，棱角还在，里面透着一团白雾 */
function ice(kit: Kit, color: string) {
  /** power 越大越方，2 是球；melt 是表面起伏的幅度 */
  const chunk = (size: number, seed: number, power = 12, melt = 0.05) => {
    const g = new THREE.BoxGeometry(1, 1, 1, 20, 20, 20), p = g.getAttribute('position'), v = new THREE.Vector3();
    const n = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) { // 超椭球：介于方块和球之间
      v.fromBufferAttribute(p, i).multiplyScalar(2);
      const k = (Math.abs(v.x) ** power + Math.abs(v.y) ** power + Math.abs(v.z) ** power) ** (-1 / power); v.multiplyScalar(k);
      const normal = new THREE.Vector3(...v.toArray().map((c) => Math.sign(c) * Math.abs(c) ** (power - 1)) as [number, number, number]).normalize();
      const w = 2.6, bump = Math.sin(v.x * w + seed) * Math.sin(v.y * w + seed * 2) * Math.sin(v.z * w + seed * 3);
      normal.x -= 0.18 * Math.cos(v.x * w + seed); normal.y -= 0.18 * Math.cos(v.y * w + seed * 2); normal.z -= 0.18 * Math.cos(v.z * w + seed * 3); // 高光跟着起伏走
      normal.normalize().toArray(n, i * 3);
      v.multiplyScalar(size / 2 * (1 + melt * bump)); p.setXYZ(i, v.x, v.y, v.z);
    }
    g.setAttribute('normal', new THREE.BufferAttribute(n, 3));
    return g;
  };
  const shell = mergeGeometries([
    chunk(0.19, 1).scale(1.05, 0.9, 1).rotateY(0.3).translate(-0.01, -0.054, 0),
    chunk(0.125, 2).rotateZ(0.25).rotateY(-0.5).translate(0.015, 0.075, 0.012),
    chunk(0.085, 4).rotateY(0.8).translate(0.075, -0.097, 0.085),
  ]);
  const core = new THREE.MeshLambertMaterial({ color: '#ffffff', emissive: '#9fdcff', emissiveIntensity: 0.15, transparent: true, opacity: 0.45, depthWrite: false });
  const fog = kit.mesh(mergeGeometries([chunk(0.1, 3, 2, 0.5).translate(-0.01, -0.05, 0), chunk(0.06, 5, 2, 0.5).translate(0.015, 0.072, 0.012)]), core);
  // 先画白芯，再只写深度，最后画外壳：每个像素只叠一层冰，几块重叠处才不会露出破面
  const depth = kit.mesh(shell, new THREE.MeshBasicMaterial({ colorWrite: false, transparent: true }));
  fog.renderOrder = -3; depth.renderOrder = -2; fog.castShadow = depth.castShadow = false;
  kit.mesh(shell, finish({ color, emissive: '#5fb4e6', emissiveIntensity: 0.12, roughness: 0.08, transparent: true, opacity: 0.6 }, 0.9)).renderOrder = -1;
}

/** 叠了五层的毛巾：一条布来回折起来，两侧有浅色条纹 */
function cloth(kit: Kit, color: string) {
  const T = 0.019, GAP = 0.0205, HALF = 0.07, W = 0.112, LAYERS = 5, path = new THREE.CurvePath<THREE.Vector3>(), y0 = -0.1 + T / 2;
  const p = (y: number, z: number) => new THREE.Vector3(0, y0 + y, z);
  for (let i = 0; i < LAYERS; i++) {
    const s = i % 2 ? -1 : 1, y = i * GAP, last = i === LAYERS - 1, bulge = -s * (HALF + 0.014);
    path.add(new THREE.LineCurve3(p(y, s * HALF), p(y, -s * (HALF + (last ? 0.006 : 0)))));
    if (!last) path.add(new THREE.CubicBezierCurve3(p(y, -s * HALF), p(y, bulge), p(y + GAP, bulge), p(y + GAP, -s * HALF)));
  }
  const RINGS = 180, FLAT = 36, ROUND = 8, sides = 2 * (FLAT + ROUND), at = new THREE.Vector3(), dir = new THREE.Vector3(), outline: [number, number][] = [];
  for (const s of [1, -1]) { // 截面：两条长边加两个半圆
    for (let i = 0; i < FLAT; i++) outline.push([s * (-W + 2 * W * i / FLAT), s]);
    for (let i = 0; i < ROUND; i++) { const a = Math.PI * i / ROUND; outline.push([s * (W + Math.sin(a) * T * 0.5), s * Math.cos(a)]); }
  }
  outline.push(outline[0]);
  const geo = skin(RINGS, sides, (i, j, v) => {
    const t = i / RINGS, end = Math.min(i, RINGS - i), k = end < 4 ? Math.sqrt(1 - (1 - end / 4) ** 2) : 1; // 两头收圆
    path.getPointAt(t, at); path.getTangentAt(t, dir);
    const [x, side] = outline[j], lift = side * T / 2 * k;
    const wave = 0.0035 * Math.sin(x * 34 + at.z * 22) * (at.y - y0) / (GAP * (LAYERS - 1)); // 越往上越不平整
    v.set(x * (1 + 0.02 * Math.sin(t * 21)) * (0.94 + 0.06 * k), at.y + dir.z * lift + wave, at.z - dir.y * lift);
  }, (i, j) => [outline[j][0] * 60, i / RINGS * 48]);
  const main = new THREE.Color(color), stripe = new THREE.Color(CREAM);
  paint(geo, (k, c) => { const x = Math.abs(outline[k % (sides + 1)][0]); c.copy((x > 0.062 && x < 0.07) || (x > 0.08 && x < 0.1) ? stripe : main); });
  kit.add(geo, 'cloth');
}

/** 图案牌：圆角边框嵌着一块浅色的板 */
function tile(kit: Kit, color: string, face: THREE.Material) {
  const bevel = 0.004, frame = roundedRect(new THREE.Shape(), TILE_SIZE, 0.018), size = TILE_SIZE - 0.04;
  frame.holes.push(roundedRect(new THREE.Path(), TILE_SIZE - 0.056, 0.006));
  const depth = 0.046 - bevel * 2, geo = new THREE.ExtrudeGeometry(frame, { depth, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 4, curveSegments: 8 });
  kit.add(toCreasedNormals(geo, 0.6), 'gloss', color, 0, 0, -depth / 2);
  kit.mesh(new THREE.PlaneGeometry(size, size).translate(0, 0, 0.016), face); // 只有 +Z 一面有图案
  kit.add(new THREE.PlaneGeometry(size, size).rotateY(Math.PI), 'gloss', color, 0, 0, -0.016); // 背面和边框同色
}

/** 上下一样粗的直筒，两头是玻璃，中间包着防滑的皮 */
function lens(kit: Kit, color: string) {
  kit.add(forward(lathe([[0.066, -0.13], [0.066, 0.13]], 48)), 'gloss', color);
  kit.add(forward(lathe([[0.066, -0.052], [0.0685, -0.052, 0.001], [0.0685, 0.052, 0.001], [0.066, 0.052]], 48)), 'matte', LEATHER);
  for (const s of [-1, 1]) {
    const flip = (g: THREE.BufferGeometry) => (s < 0 ? g.rotateY(Math.PI) : g);
    kit.add(flip(forward(lathe([[0.066, 0.053], [0.0695, 0.053, 0.001], [0.0695, 0.059, 0.001], [0.066, 0.059]], 48))), 'metal', BRASS);
    kit.add(flip(forward(lathe([[0.066, 0.11], [0.0705, 0.11, 0.001], [0.0705, 0.117, 0.001], [0.0685, 0.118, 0.0005], [0.0685, 0.121, 0.0005], [0.072, 0.122, 0.001], [0.072, 0.146, 0.003], [0.061, 0.146, 0.002], [0.059, 0.13]], 48))), 'metal', BRASS);
    kit.add(flip(forward(lathe([[0.061, 0.132], [0.04, 0.137, 0.02], [0, 0.139]], 48))), 'gloss', '#4f7f94'); // 微微鼓起的镜片
  }
}

/** 粗杆圆头的颜料笔，笔头朝前。蘸了颜料的只有前面一截刷毛 */
function brush(kit: Kit, color: string, paint: THREE.Material) {
  kit.add(forward(lathe([[0, -0.21], [0.013, -0.21, 0.005], [0.022, -0.165, 0.03], [0.016, -0.06, 0.04], [0.026, 0.02, 0.02], [0.026, 0.046]], 32)), 'gloss', color);
  kit.add(forward(lathe([[0.02, 0.04], [0.0285, 0.04, 0.001], [0.0285, 0.052, 0.001], [0.0268, 0.055, 0.001], [0.0268, 0.06, 0.001], [0.0285, 0.063, 0.001], [0.0315, 0.108, 0.001], [0.028, 0.108]], 32)), 'metal', STEEL); // 箍着刷毛的铁皮
  const hair = lathe([[0.0295, 0.1], [0.036, 0.13, 0.01], [0.038, 0.155]], 96), p = hair.getAttribute('position');
  for (let i = 0; i < p.count; i++) { const k = 1 + 0.025 * Math.cos(Math.atan2(p.getZ(i), p.getX(i)) * 24); p.setXYZ(i, p.getX(i) * k, p.getY(i), p.getZ(i) * k); } // 一绺一绺的
  hair.computeVertexNormals();
  kit.add(forward(hair), 'matte', BRISTLE);
  kit.mesh(new THREE.SphereGeometry(1, 32, 20).scale(0.042, 0.042, 0.06).translate(0, 0, -0.165), paint);
}

export interface PropModel { root: THREE.Group; glow?: THREE.MeshLambertMaterial; face?: THREE.MeshStandardMaterial; /** 颜料笔的笔头 */ paint?: THREE.MeshStandardMaterial; /** 外形最低处比碰撞球底高出多少 */ gap: number }

export function buildProp({ kind, r, color }: PropSpawn): PropModel {
  const kit = new Kit(), model: Omit<PropModel, 'root' | 'gap'> = {};
  if (kind === 'ball') ball(kit, r, color);
  else if (kind === 'kettle') kettle(kit, color);
  else if (kind === 'ice') ice(kit, color);
  else if (kind === 'cloth') cloth(kit, color);
  else if (kind === 'lens') lens(kit, color);
  else if (kind === 'tile' || kind === 'plate') tile(kit, color, model.face = finish({ roughness: 0.8 }, 0.15));
  else if (kind === 'mic') mic(kit, color, model.glow = new THREE.MeshLambertMaterial({ color: '#7a2b20', emissive: '#ff3b1f', emissiveIntensity: 0 }));
  else if (kind === 'brush') brush(kit, color, model.paint = finish({ color: BRISTLE, map: dyeTexture(0), roughness: 0.4 }, 0.25));
  else if (kind === 'torch') torch(kit, color, model.glow = new THREE.MeshLambertMaterial({ color: '#fff6d8', emissive: '#fff1c0', emissiveIntensity: 0 }));
  else radio(kit, color, model.glow = new THREE.MeshLambertMaterial({ color: '#7a2b20', emissive: '#ff3b1f', emissiveIntensity: 0 }));
  const root = kit.build();
  return { root, ...model, gap: kind === 'ball' ? 0 : Math.max(0, new THREE.Box3().setFromObject(root).min.y + r) };
}

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import rockA from '../../assets/rock_07.json';
import rockB from '../../assets/rock_09.json';
import { solids } from '../../../shared/world/map.ts';
import type { Solid } from '../../../shared/world/solid.ts';
import { type Environment, SPACING } from '../../../shared/world/terrain.ts';
import type { Ground } from './ground.ts';
import { foliage, GRASS_TINT, nature, NOISE, patch, SURFACE, surfaceUniforms } from './shared.ts';

const TILE = 40; // 按这么大的方块分组，看不见的整组跳过

/** 固定种子的随机数：每次进来看到的都一样 */
function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- 树 ----------
/** 收集顶点。wood：1 = 树皮，0 = 枝叶；sway：随风摆动的幅度 */
class Builder {
  pos: number[] = []; nor: number[] = []; uv: number[] = []; kind: number[] = []; index: number[] = [];
  vertex(p: THREE.Vector3, n: THREE.Vector3, u: number, v: number, wood: number, sway: number) {
    this.pos.push(p.x, p.y, p.z); this.nor.push(n.x, n.y, n.z); this.uv.push(u, v); this.kind.push(wood, sway);
    return this.pos.length / 3 - 1;
  }
  /** 一段树干或枝条 */
  limb(a: THREE.Vector3, b: THREE.Vector3, ra: number, rb: number, sides = 7) {
    const dir = b.clone().sub(a).normalize(), u = new THREE.Vector3(1, 0, 0.3).cross(dir).normalize(), w = dir.clone().cross(u), first = this.pos.length / 3;
    for (let i = 0; i <= sides; i++) {
      const t = i / sides * Math.PI * 2, n = u.clone().multiplyScalar(Math.cos(t)).addScaledVector(w, Math.sin(t));
      this.vertex(a.clone().addScaledVector(n, ra), n, i / sides, a.y, 1, 0);
      this.vertex(b.clone().addScaledVector(n, rb), n, i / sides, b.y, 1, 0);
    }
    for (let i = 0; i < sides; i++) { const k = first + i * 2; this.index.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); }
  }
  build() {
    const g = new THREE.BufferGeometry();
    for (const [name, data, size] of [['position', this.pos, 3], ['normal', this.nor, 3], ['uv', this.uv, 2], ['kind', this.kind, 2]] as const) g.setAttribute(name, new THREE.Float32BufferAttribute(data, size));
    g.setIndex(this.index);
    return g;
  }
}
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** 云杉，高 1。枝条一层层绕着主干，下长上短，末端下垂。 */
function fir(seed: number) {
  const r = random(seed), b = new Builder(), levels = 23;
  b.limb(V(0, -0.03, 0), V(0, 0.55, 0), 0.017, 0.008); b.limb(V(0, 0.55, 0), V(0, 0.985, 0), 0.008, 0.001, 5);
  for (let l = 0; l < levels; l++) {
    const t = l / (levels - 1), y = 0.13 + 0.83 * t ** 0.92, n = t > 0.85 ? 4 : 7, turn = r() * 7;
    for (let i = 0; i < n; i++) {
      const a = turn + i / n * Math.PI * 2 + (r() - 0.5) * 0.5, len = (0.205 * (1 - t) ** 0.8 + 0.028) * (0.78 + r() * 0.4) * (l === 0 ? 0.7 : 1);
      const dir = V(Math.cos(a), 0, Math.sin(a)), side = V(-Math.sin(a), 0, Math.cos(a)), roll = (r() - 0.5) * 1.3, wide = len * 0.42;
      side.multiplyScalar(Math.cos(roll)).y = Math.sin(roll);
      const lift = 0.25 * t - 0.02, droop = 0.42 * (1 - t) + 0.06, y0 = y + (r() - 0.5) * 0.035, first = b.pos.length / 3;
      for (let s = 0; s <= 2; s++) {
        const f = s / 2, at = dir.clone().multiplyScalar(len * f); at.y = y0 + len * (lift * f * 2 - droop * f * f);
        const normal = dir.clone().multiplyScalar(0.55 + f * 0.4).add(V(0, 0.75, 0)).normalize();
        for (const q of [-1, 1]) b.vertex(at.clone().addScaledVector(side, q * wide), normal, 0.25 + q * 0.235, 0.995 - f * 0.985, 0, f * 0.35 + t * 0.6);
      }
      for (let s = 0; s < 2; s++) { const k = first + s * 2; b.index.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); }
    }
  }
  // 树梢
  for (let i = 0; i < 2; i++) {
    const a = i * Math.PI / 2, d = V(Math.cos(a) * 0.022, 0, Math.sin(a) * 0.022), first = b.pos.length / 3;
    for (const [y, v] of [[0.9, 0.5], [1, 0.01]]) for (const q of [-1, 1]) b.vertex(V(d.x * q, y, d.z * q), V(0, 1, 0), 0.25 + q * 0.12, v, 0, 1);
    b.index.push(first, first + 2, first + 1, first + 1, first + 2, first + 3);
  }
  return b.build();
}

/** 阔叶树，高 1。树冠由几团枝叶组成。 */
function leafy(seed: number) {
  const r = random(seed), b = new Builder(), fork = V((r() - 0.5) * 0.06, 0.34, (r() - 0.5) * 0.06), heart = V(0, 0.55, 0);
  b.limb(V(0, -0.05, 0), V(fork.x * 0.4, 0.16, fork.z * 0.4), 0.036, 0.026); b.limb(V(fork.x * 0.4, 0.16, fork.z * 0.4), fork, 0.026, 0.021);
  const blobs = Array.from({ length: 7 }, (_, i) => {
    const a = i * 2.4 + r(), k = i ? 0.15 + r() * 0.08 : 0;
    return { at: V(Math.cos(a) * k * (1.1 - i * 0.04), i ? 0.42 + (i / 6) * 0.36 + r() * 0.06 : 0.84, Math.sin(a) * k * (1.1 - i * 0.04)), size: 0.15 + r() * 0.05 };
  });
  for (const { at, size } of blobs) {
    b.limb(fork, at, 0.014, 0.004, 5);
    for (let i = 0; i < 17; i++) {
      const n = V(r() * 2 - 1, r() * 2 - 0.8, r() * 2 - 1).normalize(), c = at.clone().addScaledVector(n, size * (0.35 + r() * 0.5));
      const x = V(r() - 0.5, r() - 0.5, r() - 0.5).cross(n).normalize(), y = n.clone().cross(x), k = size * (0.62 + r() * 0.35), first = b.pos.length / 3;
      for (const [u, v] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const p = c.clone().addScaledVector(x, u * k).addScaledVector(y, v * k);
        b.vertex(p, p.clone().sub(heart).normalize().add(V(0, 0.35, 0)).normalize(), 0.75 + u * 0.235, 0.5 + v * 0.48, 0, p.y);
      }
      b.index.push(first, first + 1, first + 2, first + 2, first + 1, first + 3);
    }
  }
  return b.build();
}

const WIND = `#ifdef USE_INSTANCING
  vec4 root = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0); vShade = hash1(root.xz);
  float gust = sin(time * 1.3 + root.x * 0.11 + root.z * 0.07) + 0.5 * sin(time * 2.9 + root.x * 0.5 + position.y * 9.0);
  transformed.xz += gust * kind.y * vec2(0.0035, 0.0024) * position.y;
  transformed.y += sin(time * 4.1 + position.x * 31.0 + root.z) * kind.y * 0.0012;
#endif
`;
const LEAF_ALPHA = `{ vec2 g = fwidth(vMapUv) * vec2(1024.0, 512.0); diffuseColor.a *= 1.0 + 0.32 * max(0.0, log2(max(max(g.x, g.y), 1.0))); }`; // 缩小后叶子会变稀，补回来

function treeMaterial() {
  const m = new THREE.MeshStandardMaterial({ map: foliage, alphaTest: 0.42, alphaToCoverage: true, side: THREE.DoubleSide, roughness: 0.85 });
  patch(m, { time: nature.time, sunDir: nature.sunDir, sunColor: nature.sunColor }, [
    ['common', `#include <common>\nattribute vec2 kind; varying vec2 vKind; varying float vShade; varying vec3 vLocal; uniform float time; ${NOISE}`],
    ['begin_vertex', `#include <begin_vertex>\nvKind = kind; vLocal = position; vShade = 0.5;\n${WIND}`],
  ], [
    ['common', `#include <common>\nvarying vec2 vKind; varying float vShade; varying vec3 vLocal; uniform vec3 sunDir, sunColor; ${NOISE}`],
    ['map_fragment', `if (vKind.x > 0.5) {
  float groove = vnoise(vec2(vMapUv.x * 15.0, vMapUv.y * 60.0)) * 0.6 + vnoise(vec2(vMapUv.x * 40.0, vMapUv.y * 190.0)) * 0.4;
  diffuseColor = vec4(mix(vec3(0.035, 0.026, 0.02), vec3(0.19, 0.15, 0.12), groove), 1.0);
} else {
  diffuseColor = texture2D(map, vMapUv); ${LEAF_ALPHA}
  diffuseColor.rgb *= (vMapUv.x > 0.5 ? mix(vec3(0.95, 1.35, 0.75), vec3(1.5, 1.6, 0.8), vShade) : mix(vec3(0.85, 1.0, 0.85), vec3(1.15, 1.15, 0.85), vShade)) * mix(0.55, 1.1, smoothstep(0.02, 0.24, length(vLocal.xz))); // 树冠里面暗，外面亮
}`],
    // 叶片两面都按树冠整体的朝向受光，否则一半叶子会是黑的
    ['normal_fragment_begin', 'float faceDirection = 1.0; vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;'],
    // 逆光时叶子透出的光
    ['lights_fragment_end', `#include <lights_fragment_end>
if (vKind.x < 0.5) { reflectedLight.indirectDiffuse *= vec3(1.5, 1.4, 1.1); vec3 L = normalize((viewMatrix * vec4(sunDir, 0.0)).xyz); reflectedLight.directDiffuse += diffuseColor.rgb * sunColor * 0.25 * pow(max(dot(-normalize(vViewPosition), L), 0.0), 3.0) * smoothstep(0.0, 0.2, sunDir.y); }`],
  ]);
  return m;
}

/** 按方块分组的实例 */
function scatter(group: THREE.Group, geometry: THREE.BufferGeometry, material: THREE.Material, list: THREE.Matrix4[], tile: number, shadow: boolean) {
  const tiles = new Map<string, THREE.Matrix4[]>();
  for (const m of list) {
    const k = `${Math.floor(m.elements[12] / tile)},${Math.floor(m.elements[14] / tile)}`, t = tiles.get(k);
    if (t) t.push(m); else tiles.set(k, [m]);
  }
  for (const t of tiles.values()) {
    const mesh = new THREE.InstancedMesh(geometry, material, t.length);
    t.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.castShadow = shadow; mesh.receiveShadow = shadow;
    group.add(mesh);
  }
}
const UP = V(0, 1, 0);
const place = (x: number, y: number, z: number, yaw: number, sx: number, sy: number, sz = sx) =>
  new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromAxisAngle(UP, yaw), V(sx, sy, sz));

let shapes: { fir: THREE.BufferGeometry[]; leafy: THREE.BufferGeometry[]; material: THREE.Material } | null = null;
const trees = () => shapes ??= { fir: [fir(3), fir(8), fir(21)], leafy: [leafy(5), leafy(11), leafy(30)], material: treeMaterial() };

export function createTrees(e: Environment) {
  const group = new THREE.Group(), { fir, leafy, material } = trees(), mine = solids.filter((s) => s.tree && Math.abs(s.x - e.x) < SPACING / 2);
  for (const [kind, variants] of [['fir', fir], ['leafy', leafy]] as const) variants.forEach((geo, v) => {
    const list = mine.flatMap((s, i) => {
      if (s.tree !== kind || i % 3 !== v) return [];
      const y = s.y0 + 0.5, h = e.id === 'island' ? (s.y1 - y) * (kind === 'fir' ? 2.3 : 1.7) : s.y1 - y; // 小岛上碰撞体只有树干那么高
      const wide = h * (kind === 'fir' ? 0.85 + (i % 7) * 0.04 : 1.05 + (i % 5) * 0.05);
      return [place(s.x - e.x, y, s.z, i * 1.7, wide, h)];
    });
    scatter(group, geo, material, list, TILE, true);
  });
  return group;
}

// ---------- 远处的树林：两片交叉的贴图，图是用上面的树现拍的 ----------
function portrait(renderer: THREE.WebGLRenderer, geometry: THREE.BufferGeometry) {
  const target = new THREE.WebGLRenderTarget(256, 512, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, type: THREE.HalfFloatType });
  const flat = new THREE.MeshBasicMaterial({ map: foliage, alphaTest: 0.35, side: THREE.DoubleSide });
  patch(flat, {}, [['common', '#include <common>\nattribute vec2 kind; varying vec2 vKind; varying vec3 vLocal;'], ['begin_vertex', '#include <begin_vertex>\nvKind = kind; vLocal = position;']], [
    ['common', '#include <common>\nvarying vec2 vKind; varying vec3 vLocal;'],
    ['map_fragment', 'diffuseColor = vKind.x > 0.5 ? vec4(0.09, 0.07, 0.055, 1.0) : texture2D(map, vMapUv); if (vKind.x < 0.5) diffuseColor.rgb *= mix(0.6, 1.15, smoothstep(0.0, 0.2, vLocal.z + 0.06));'],
  ]);
  const scene = new THREE.Scene(), camera = new THREE.OrthographicCamera(-0.32, 0.32, 1.02, -0.02, 0.1, 4);
  scene.add(new THREE.Mesh(geometry, flat)); camera.position.z = 2;
  const before = renderer.getClearColor(new THREE.Color()), alpha = renderer.getClearAlpha();
  renderer.setClearColor('#000000', 0); renderer.setRenderTarget(target); renderer.clear(); renderer.render(scene, camera); renderer.setRenderTarget(null); renderer.setClearColor(before, alpha);
  flat.dispose();
  return target.texture;
}
const portraits = new Map<string, THREE.Texture>();

export function createDistantForest(e: Environment, ground: Ground, renderer: THREE.WebGLRenderer) {
  const group = new THREE.Group(), { far } = ground;
  if (!far) return group;
  const r = random(e.x + 9), lists: Record<'fir' | 'leafy', THREE.Matrix4[]> = { fir: [], leafy: [] }, valley = e.id === 'valley';
  for (let i = 0; i < 26000; i++) {
    const a = r() * Math.PI * 2, d = 150 + r() ** 1.5 * 640, x = Math.cos(a) * d, z = Math.sin(a) * d, size = r(), k = r();
    if (Math.max(Math.abs(x), Math.abs(z)) < e.grid.half - 6) continue;
    const near = Math.max(Math.abs(x), Math.abs(z)) < e.grid.half, y = near ? e.grid.at(x, z) : far.at(x, z), slope = Math.hypot(far.at(x + 6, z) - far.at(x - 6, z), far.at(x, z + 6) - far.at(x, z - 6)) / 12;
    if (y < 1.5 || slope > 1.05 || k > 1.15 - y / (valley ? 210 : 105)) continue; // 越高越稀，直到林线
    const h = 7 + size * 8;
    lists[valley && y < 30 && k < 0.4 ? 'leafy' : 'fir'].push(place(x, y - 0.4, z, r() * 3, h, h * (valley && y < 30 && k < 0.4 ? 0.65 : 1)));
  }
  const quad = new THREE.PlaneGeometry(0.64, 1.04).translate(0, 0.5, 0), cross = mergeGeometries([quad, quad.clone().rotateY(Math.PI / 2)]);
  const n = cross.getAttribute('normal');
  for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0);
  for (const kind of ['fir', 'leafy'] as const) {
    if (!lists[kind].length) continue;
    let map = portraits.get(kind);
    if (!map) portraits.set(kind, map = portrait(renderer, trees()[kind][0]));
    const m = new THREE.MeshLambertMaterial({ map, alphaTest: 0.42, alphaToCoverage: true, side: THREE.DoubleSide });
    patch(m, {}, [['common', `#include <common>\nvarying float vShade; ${NOISE}`], ['begin_vertex', '#include <begin_vertex>\nvShade = hash1(instanceMatrix[3].xz);']], [
      ['common', '#include <common>\nvarying float vShade;'],
      ['map_fragment', 'diffuseColor = texture2D(map, vMapUv); diffuseColor.rgb /= max(diffuseColor.a, 0.02); // 缩小后混进了透明处的黑色，除掉\ndiffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1))), diffuseColor.rgb, 0.72) * mix(vec3(1.2, 1.3, 1.25), vec3(1.9, 1.85, 1.5), vShade) * mix(0.5, 1.05, vMapUv.y);'],
      ['normal_fragment_begin', 'float faceDirection = 1.0; vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;'],
    ]);
    scatter(group, cross, m, lists[kind], 260, false);
  }
  return group;
}

// ---------- 岩石 ----------
/** 扫描得来的石头减面而成；把顶上削平一些，和能站上去的高度对得上 */
function stone({ p, i }: { p: number[]; i: number[] }) {
  const geo = new THREE.BufferGeometry(), TOP = 0.62;
  geo.setAttribute('position', new THREE.Float32BufferAttribute(p.map((v, k) => (k % 3 === 1 ? (Math.min(v, TOP + (v - TOP) * 0.15) + 1) / (TOP + 1.02) : v)), 3));
  geo.setIndex(i); geo.computeVertexNormals();
  return geo; // 高度 0–1，水平 ±1
}
export function createRocks(e: Environment) {
  const group = new THREE.Group(), mine: Solid[] = solids.filter((s) => s.rock && Math.abs(s.x - e.x) < SPACING / 2);
  const material = new THREE.MeshStandardMaterial({ roughness: 0.9 });
  patch(material, surfaceUniforms(), [
    ['common', '#include <common>\nvarying vec3 vAt; varying vec3 vUp;'],
    ['begin_vertex', '#include <begin_vertex>\nvAt = (instanceMatrix * vec4(position, 1.0)).xyz; vUp = normalize(mat3(instanceMatrix) * (normal / vec3(dot(instanceMatrix[0].xyz, instanceMatrix[0].xyz), dot(instanceMatrix[1].xyz, instanceMatrix[1].xyz), dot(instanceMatrix[2].xyz, instanceMatrix[2].xyz))));'],
  ], [
    ['common', `#include <common>\nvarying vec3 vAt; varying vec3 vUp; ${NOISE} ${GRASS_TINT} ${SURFACE}\nvec3 bumped; float rough, cavity;`],
    ['map_fragment', `{
  vec3 n = normalize(vUp); Surface s = cliff(vAt, n, dFdx(vAt), dFdy(vAt), 0.45);
  float mossy = smoothstep(0.62, 0.95, n.y + (vnoise(vAt.xz * 2.1) - 0.5) * 0.7) * smoothstep(0.5, 1.4, vAt.y) * 0.65;
  s.color = mix(s.color, grassTint(vAt.xz) * (0.5 + 0.6 * s.height), mossy);
  float wet = smoothstep(0.3, 0.05, vAt.y + (vnoise(vAt.xz * 3.0) - 0.5) * 0.15);
  diffuseColor.rgb = s.color * (1.15 - 0.4 * wet); rough = mix(0.92, 0.35, wet); cavity = 0.55 + 0.45 * smoothstep(0.0, 0.6, s.height);
  bumped = normalize(n + s.bump * 0.9);
}`],
    ['roughnessmap_fragment', 'float roughnessFactor = rough;'],
    ['normal_fragment_maps', 'normal = normalize((viewMatrix * vec4(bumped, 0.0)).xyz);'],
    ['aomap_fragment', 'reflectedLight.indirectDiffuse *= cavity;'],
  ]);
  const lists: THREE.Matrix4[][] = [[], []], r = random(e.x + 4);
  mine.forEach((s, i) => lists[i % 2].push(place(s.x - e.x, s.y0, s.z, i * 1.9, s.hx * 1.12, s.y1 - s.y0)));
  // 水边散落的小石头，不参与碰撞
  for (let i = 0; i < 5200; i++) {
    const x = (r() * 2 - 1) * 150, z = (r() * 2 - 1) * 150, k = r();
    if (Math.max(Math.abs(x), Math.abs(z)) > e.grid.half - 4) continue;
    const y = e.grid.at(x, z);
    if (y < -0.4 || y > 1.1 + k * 0.6 || Math.hypot(x, z) < 30 && e.id === 'island') continue;
    const size = 0.05 + r() ** 3 * 0.2;
    lists[i % 2].push(place(x, y - size * 0.4, z, r() * 6, size * (1 + k * 0.5), size * (0.9 + k * 0.5), size));
  }
  lists.forEach((list, i) => scatter(group, stone([rockA, rockB][i]), material, list, TILE, true));
  return group;
}

// ---------- 草 ----------
const PATCH = 44;              // 只画镜头周围这么大一块，随镜头滚动
export const MAX_TUFTS = 60000;

/** 草丛的位置在顶点着色器里算：格子跟着镜头循环，高度直接读地形，所以走动时没有额外开销。 */
export function createGrass(e: Environment, ground: Ground) {
  const geo = new THREE.InstancedBufferGeometry(), pos: number[] = [], index: number[] = [], r = random(77);
  for (let b = 0; b < 4; b++) { // 一丛 4 片；x 为左右，y 为沿草叶的位置，z 为第几片
    const first = pos.length / 3;
    pos.push(-1, 0, b, 1, 0, b, -0.7, 0.5, b, 0.7, 0.5, b, 0, 1, b);
    index.push(first, first + 1, first + 2, first + 1, first + 3, first + 2, first + 2, first + 3, first + 4);
  }
  const spots = new Float32Array(MAX_TUFTS * 4);
  for (let i = 0; i < spots.length; i++) spots[i] = r();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  geo.setAttribute('spot', new THREE.InstancedBufferAttribute(spots, 4));
  geo.setIndex(index);
  geo.instanceCount = MAX_TUFTS;
  const center = { value: new THREE.Vector2() }, material = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
  patch(material, { time: nature.time, sunDir: nature.sunDir, sunColor: nature.sunColor, center, heights: { value: ground.heights }, survey: { value: ground.survey }, area: { value: new THREE.Vector3(e.grid.n, e.grid.cell, e.grid.half) } }, [
    ['common', `#include <common>
attribute vec4 spot; varying vec3 vBlade; uniform float time; uniform vec2 center; uniform highp sampler2D heights; uniform sampler2D survey; uniform vec3 area; ${NOISE} ${GRASS_TINT}
float ground(vec2 p) {
  vec2 g = (p + area.z) / area.y; ivec2 i = ivec2(floor(g)); vec2 f = fract(g);
  float a = texelFetch(heights, i, 0).r, b = texelFetch(heights, i + ivec2(1, 0), 0).r, c = texelFetch(heights, i + ivec2(0, 1), 0).r, d = texelFetch(heights, i + ivec2(1, 1), 0).r;
  return f.x + f.y <= 1.0 ? a + (b - a) * f.x + (c - a) * f.y : d + (c - d) * (1.0 - f.x) + (b - d) * (1.0 - f.y);
}`],
    ['begin_vertex', `
vec2 cell = (fract(spot.xy - center / ${PATCH.toFixed(1)}) - 0.5) * ${PATCH.toFixed(1)} + center;
float dist = distance(cell, center), fade = smoothstep(${(PATCH / 2).toFixed(1)}, ${(PATCH / 2 - 9).toFixed(1)}, dist);
float edge = max(abs(cell.x), abs(cell.y)) < area.z - 3.0 ? 1.0 : 0.0;
float lush = texture2D(survey, clamp(cell / (2.0 * area.z) + 0.5, 0.0, 1.0)).g * edge;
float grow = smoothstep(spot.z * 0.95, spot.z * 0.95 + 0.12, lush) * fade;
float turn = spot.w * 40.0 + position.z * 1.9, tall = (0.10 + 0.20 * fract(spot.w * 7.0 + position.z * 0.37)) * (0.55 + 0.9 * vnoise(cell / 6.0)) * grow;
vec2 dir = vec2(cos(turn), sin(turn)), side = vec2(-dir.y, dir.x);
vec2 at = cell + dir * (0.02 + 0.07 * fract(turn));
float wind = sin(time * 1.7 + cell.x * 0.35 + cell.y * 0.21) * 0.6 + sin(time * 3.7 + cell.x * 1.3) * 0.25 + 0.35;
vec2 bend = dir * 0.55 + vec2(0.8, 0.45) * wind * 0.4;
float up = position.y;
vec3 transformed = vec3(at.x, 0.0, at.y);
transformed.y = ground(cell) - 0.02 + tall * up * (1.0 - 0.18 * up);
transformed.xz += side * position.x * (0.006 + 0.0011 * dist) * step(0.001, grow) + bend * tall * up * up;
vBlade = grassTint(cell) * mix(0.42, 1.55, up) * (0.8 + 0.4 * fract(spot.w * 13.0));`],
  ], [
    ['common', '#include <common>\nvarying vec3 vBlade; uniform vec3 sunDir, sunColor;'],
    ['map_fragment', 'diffuseColor.rgb = vBlade;'],
    ['normal_fragment_begin', 'float faceDirection = 1.0; vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;'],
  ]);
  const mesh = new THREE.Mesh(geo, material);
  mesh.frustumCulled = false; mesh.receiveShadow = true;
  return { mesh, follow: (x: number, z: number) => center.value.set(x, z), setDensity: (k: number) => { geo.instanceCount = Math.round(MAX_TUFTS * k); mesh.visible = k > 0; } };
}

// 树：真实的树模型预先拍成几百张枝叶小图（见 docs/development.md 的素材来源），这里按原来的位置拼回去。
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import broadData from '../../assets/broad.json';
import firA from '../../assets/fir_a.json';
import firB from '../../assets/fir_b.json';
import { solids } from '../../../shared/world/map.ts';
import { type Environment, SPACING } from '../../../shared/world/terrain.ts';
import type { Ground } from './ground.ts';
import { place, random, scatter, V } from './scatter.ts';
import { cutout, natural, nextFrame, NOISE, patch, SURFACE, surfaceUniforms } from './shared.ts';

const TILE = 28; // 按这么大的方块分组，看不见的整组跳过
interface Baked { grid: number; trunk: { p: number[]; i: number[] }; cards: number[][] }

/** 枝叶。每张小图是一个四边形：中心，加上横、竖两个半轴 */
function crown({ grid, cards }: Baked) {
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], depth: number[] = [], index: number[] = [];
  let wide = 0;
  for (const [x, , z] of cards) wide = Math.max(wide, Math.hypot(x, z));
  cards.forEach(([cx, cy, cz, ax, ay, az, bx, by, bz], k) => {
    const first = pos.length / 3, col = k % grid, row = Math.floor(k / grid);
    for (const [s, t] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const x = cx + ax * s + bx * t, y = cy + ay * s + by * t, z = cz + az * s + bz * t;
      pos.push(x, y, z);
      // 按树冠整体的朝向受光，而不是按每张小图，否则明暗是碎的
      const n = V(x, 0.1 + (y - 0.45) * 0.35, z).normalize().add(V(0, 0.35, 0)).normalize();
      nor.push(n.x, n.y, n.z);
      uv.push((col + 0.5 + s * 0.495) / grid, 1 - (row + 0.5 + t * 0.495) / grid);
      depth.push(Math.min(1, Math.hypot(x, z) / (wide * Math.max(0.25, 1.15 - y))));
    }
    index.push(first, first + 1, first + 2, first + 2, first + 1, first + 3);
  });
  const g = new THREE.BufferGeometry();
  for (const [name, data, size] of [['position', pos, 3], ['normal', nor, 3], ['uv', uv, 2], ['outer', depth, 1]] as const) g.setAttribute(name, new THREE.Float32BufferAttribute(data, size));
  g.setIndex(index);
  return g;
}
function trunk({ trunk: { p, i } }: Baked) {
  const g = new THREE.BufferGeometry();
  // 往下多伸一截，斜坡上树根不悬空
  g.setAttribute('position', new THREE.Float32BufferAttribute(p.map((v, k) => (k % 3 === 1 && v < 0.02 ? v - 0.04 : v)), 3)); g.setIndex(i); g.computeVertexNormals();
  return g;
}

const SWAY = `#ifdef USE_INSTANCING
  vec4 root = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0); vShade = hash1(root.xz);
  float gust = sin(time * 1.1 + root.x * 0.11 + root.z * 0.07) + 0.5 * sin(time * 2.6 + root.x * 0.5 + position.y * 7.0);
  transformed.xz += gust * position.y * position.y * vec2(0.0045, 0.003);
  transformed += sin(time * vec3(3.1, 4.3, 3.7) + position.zxy * 37.0 + root.x) * outer * 0.0016;
#endif
`;
const thicken = (size: number, by = 0.3) => `{ vec2 g = fwidth(vMapUv) * ${size.toFixed(1)}; diffuseColor.a *= 1.0 + ${by.toFixed(2)} * max(0.0, log2(max(max(g.x, g.y), 1.0))); }`; // 缩小后叶子会变稀，补回来
/** 两面同样受光 */
const ONE_SIDED = 'float faceDirection = 1.0; vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;';

/** 每棵树深浅、黄绿略有不同 */
const tone = (fir: boolean) => fir ? 'mix(vec3(1.35, 1.4, 1.2), vec3(1.95, 1.8, 1.3), vShade)' : 'mix(vec3(1.5, 1.5, 1.0), vec3(2.3, 1.95, 1.0), vShade)';

function leafMaterial(map: THREE.Texture, fir: boolean) {
  const m = new THREE.MeshLambertMaterial({ map, alphaTest: 0.4, alphaToCoverage: true, side: THREE.DoubleSide });
  natural(m, {}, [
    ['common', `attribute float outer; varying float vOuter, vShade, vHigh; uniform float time; ${NOISE}`],
    ['begin_vertex', `#include <begin_vertex>\nvOuter = outer; vHigh = position.y; vShade = 0.5;\n${SWAY}vAt = (instanceMatrix * vec4(transformed, 1.0)).xyz;`],
  ], [
    ['common', 'varying float vOuter, vShade, vHigh; float inner;'],
    ['map_fragment', `diffuseColor = texture2D(map, vMapUv); ${thicken(2048)}
  inner = mix(0.3, 1.0, smoothstep(0.1, 0.9, vOuter + (vHigh - 0.5) * 0.5));
  diffuseColor.rgb *= ${tone(fir)};`],
    ['normal_fragment_begin', ONE_SIDED],
    // 树冠里面照不到多少光；逆光时叶子会透亮
    ['lights_fragment_end', `#include <lights_fragment_end>
  reflectedLight.indirectDiffuse *= inner * openSky(vAt) * vec3(1.05, 1.1, 0.95); reflectedLight.directDiffuse *= 0.35 + 0.65 * inner;
  { vec3 L = normalize((viewMatrix * vec4(sunDir, 0.0)).xyz); float back = max(dot(-normalize(vViewPosition), L), 0.0);
  reflectedLight.directDiffuse += diffuseColor.rgb * vec3(1.15, 1.2, 0.5) * sunColor * sunShadow * inner * (${fir ? '0.10 + 0.5' : '0.2 + 0.95'} * pow(back, 4.0)) * (1.0 - 0.8 * night); }`],
  ], true);
  return m;
}
function barkMaterial() {
  const m = new THREE.MeshLambertMaterial();
  natural(m, surfaceUniforms(), [
    ['common', `varying vec3 vUp; const float outer = 0.0; varying float vShade; uniform float time; ${NOISE}`],
    ['begin_vertex', `#include <begin_vertex>\n${SWAY}vAt = (instanceMatrix * vec4(transformed, 1.0)).xyz; vUp = normalize(mat3(instanceMatrix) * normal);`],
  ], [
    ['common', `varying vec3 vUp; ${SURFACE} vec3 bumped;`],
    ['map_fragment', '{ vec3 n = normalize(vUp); Surface s = cliff(BARK, vAt, n, dFdx(vAt), dFdy(vAt), 0.8); diffuseColor.rgb = s.color * 1.15; bumped = normalize(n + s.bump * 0.9); }'],
    ['normal_fragment_maps', 'normal = normalize((viewMatrix * vec4(bumped, 0.0)).xyz);'],
    ['aomap_fragment', 'reflectedLight.indirectDiffuse *= 0.6;'],
  ], true);
  return m;
}

interface Kind { crown: THREE.BufferGeometry; trunk: THREE.BufferGeometry; leaves: THREE.Material; map: THREE.Texture; ready: Promise<void>; portrait?: THREE.Texture }
let shapes: { fir: Kind[]; leafy: Kind[]; bark: THREE.Material } | null = null;
function trees() {
  if (shapes) return shapes;
  const kind = (name: string, data: unknown, fir: boolean): Kind => {
    const { map, ready } = cutout(name);
    return { crown: crown(data as Baked), trunk: trunk(data as Baked), leaves: leafMaterial(map, fir), map, ready };
  };
  return shapes = { fir: [kind('fir_a', firA, true), kind('fir_b', firB, true)], leafy: [kind('broad', broadData, false)], bark: barkMaterial() };
}

// ---------- 远处的树林：两片交叉的贴图，图是用上面的树现拍的 ----------
const FRAME = 0.42; // 照片的半宽，树高为 1
function portrait(renderer: THREE.WebGLRenderer, kind: Kind) {
  const target = new THREE.WebGLRenderTarget(256, 320, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, type: THREE.HalfFloatType });
  const leaves = new THREE.MeshBasicMaterial({ map: kind.map, alphaTest: 0.35, side: THREE.DoubleSide }), wood = new THREE.MeshBasicMaterial({ color: '#4a3d31' });
  patch(leaves, {}, [['common', '#include <common>\nattribute float outer; varying float vOuter;'], ['begin_vertex', '#include <begin_vertex>\nvOuter = outer * (0.55 + 0.45 * smoothstep(-0.1, 0.12, position.z));']], [
    ['common', '#include <common>\nvarying float vOuter;'],
    ['map_fragment', 'diffuseColor = texture2D(map, vMapUv); diffuseColor.rgb *= mix(0.4, 1.1, vOuter);'],
  ]);
  const scene = new THREE.Scene().add(new THREE.Mesh(kind.crown, leaves), new THREE.Mesh(kind.trunk, wood)), camera = new THREE.OrthographicCamera(-FRAME, FRAME, 1.02, -0.02, 0.1, 4);
  camera.position.z = 2;
  const before = renderer.getClearColor(new THREE.Color()), alpha = renderer.getClearAlpha();
  renderer.setClearColor('#000000', 0); renderer.setRenderTarget(target); renderer.clear(); renderer.render(scene, camera); renderer.setRenderTarget(null); renderer.setClearColor(before, alpha);
  leaves.dispose(); wood.dispose();
  return target.texture;
}

/** 替身：两片交叉的照片。portraits 要等枝叶贴图就绪 */
async function standIns(e: Environment, renderer: THREE.WebGLRenderer) {
  const { fir, leafy } = trees(), kinds = [...fir, ...leafy];
  for (const kind of kinds) { await kind.ready; kind.portrait ??= portrait(renderer, kind); await nextFrame(); } // 一帧拍一种
  const quad = new THREE.PlaneGeometry(FRAME * 2, 1.04).translate(0, 0.5, 0), cross = mergeGeometries([quad, quad.clone().rotateY(Math.PI / 2)]);
  const n = cross.getAttribute('normal'), at = cross.getAttribute('position');
  for (let i = 0; i < n.count; i++) n.setXYZ(i, at.getX(i) * 1.6, 0.55, at.getZ(i) * 1.6); // 像圆的树冠那样受光
  return { cross, materials: kinds.map((kind, i) => {
    const map = kind.portrait!, m = new THREE.MeshLambertMaterial({ map, alphaTest: 0.4, alphaToCoverage: true, side: THREE.DoubleSide });
    natural(m, { offset: { value: e.x } }, [['common', `varying float vShade; varying vec3 vRound; ${NOISE}`], ['begin_vertex', '#include <begin_vertex>\nvAt = (instanceMatrix * vec4(position, 1.0)).xyz; vShade = hash1(instanceMatrix[3].xz); vRound = mat3(instanceMatrix) * normal;']], [
      ['common', 'varying float vShade; varying vec3 vRound; uniform float offset;'],
      ['map_fragment', `diffuseColor = texture2D(map, vMapUv); diffuseColor.rgb /= max(diffuseColor.a, 0.02); // 缩小后混进了透明处的黑色，除掉
  diffuseColor.rgb *= mix(vec3(0.8), ${tone(i < fir.length)}, step(diffuseColor.r, diffuseColor.g)); ${thicken(256, 0.12)}`], // 树干不跟着叶子变色
      ['normal_fragment_begin', 'float faceDirection = 1.0; vec3 normal = normalize((viewMatrix * vec4(normalize(vRound) + normalize(cameraPosition - vec3(offset, 0.0, 0.0) - vAt) * 0.5, 0.0)).xyz); vec3 nonPerturbedNormal = normal;'],
      ['aomap_fragment', 'reflectedLight.indirectDiffuse *= mix(0.45, 1.0, vMapUv.y) * openSky(vAt); reflectedLight.directDiffuse *= 0.72; // 真树的枝叶互相遮挡'],
    ], true);
    return m;
  }) };
}

/** 这么远以外的树换成替身 */
const SWAP = 70;

export function createForest(e: Environment, { far }: Ground, renderer: THREE.WebGLRenderer) {
  const group = new THREE.Group(), { fir, leafy, bark } = trees(), kinds = [...fir, ...leafy], tiles = new Map<string, { x: number; z: number; real: THREE.Group; fake: THREE.Group; lists: THREE.Matrix4[][] }>();
  solids.filter((s) => s.tree && Math.abs(s.x - e.x) < SPACING / 2).forEach((s, i) => {
    const y = s.y0 + 0.5, h = e.id === 'island' ? (s.y1 - y) * (s.tree === 'fir' ? 2.3 : 1.7) : s.y1 - y; // 小岛上碰撞体只有树干那么高
    const kind = s.tree === 'fir' ? i % fir.length : fir.length + i % leafy.length, wide = h * (s.tree === 'fir' ? 0.85 + (i % 7) * 0.05 : 1 + (i % 5) * 0.06);
    const a = Math.floor((s.x - e.x) / TILE), b = Math.floor(s.z / TILE), k = `${a},${b}`;
    let t = tiles.get(k);
    if (!t) tiles.set(k, t = { x: (a + 0.5) * TILE, z: (b + 0.5) * TILE, real: new THREE.Group(), fake: new THREE.Group(), lists: kinds.map(() => []) });
    t.lists[kind].push(place(s.x - e.x, y, s.z, i * 1.7, wide, h));
  });
  for (const { real, fake, lists } of tiles.values()) {
    lists.forEach((list, i) => { if (list.length) { scatter(real, kinds[i].crown, kinds[i].leaves, list, Infinity, true); scatter(real, kinds[i].trunk, bark, list, Infinity, true); } });
    real.visible = false; // 枝叶贴图到了再出现，免得先看到一片光杆
    group.add(real, fake);
  }

  let loaded = false;
  void standIns(e, renderer).then(({ cross, materials }) => {
    for (const { fake, lists } of tiles.values()) lists.forEach((list, i) => { if (list.length) scatter(fake, cross, materials[i], list, Infinity, false); });
    loaded = true;
    if (!far) return;
    // 能走的范围之外的树林，只有替身
    const r = random(e.x + 9), lists: THREE.Matrix4[][] = kinds.map(() => []), valley = e.id === 'valley';
    for (let i = 0; i < 42000; i++) {
      const a = r() * Math.PI * 2, d = 150 + r() ** 1.4 * 700, x = Math.cos(a) * d, z = Math.sin(a) * d, size = r(), k = r();
      const reach = Math.max(Math.abs(x), Math.abs(z));
      if (reach < e.grid.half - 6) continue;
      const y = reach < e.grid.half ? e.grid.at(x, z) : far.at(x, z), slope = Math.hypot(far.at(x + 6, z) - far.at(x - 6, z), far.at(x, z + 6) - far.at(x, z - 6)) / 12;
      if (y < 1.5 || slope > 0.95 || k > 1.15 - y / (valley ? 210 : 105)) continue; // 越高越稀，直到林线
      const h = 7 + size * 8, broad = valley && y < 30 && k < 0.4;
      lists[broad ? fir.length : i % fir.length].push(place(x, y - 0.4, z, r() * 3, h * (0.85 + k * 0.3), broad ? h * 0.7 : h));
    }
    lists.forEach((list, i) => { if (list.length) scatter(group, cross, materials[i], list, 260, false); });
  });

  return { group, follow(x: number, z: number) {
    for (const t of tiles.values()) { const near = Math.hypot(t.x - x, t.z - z) < SWAP; t.real.visible = loaded && near; t.fake.visible = !near; }
  } };
}

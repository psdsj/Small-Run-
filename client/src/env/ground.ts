import * as THREE from 'three';
import { solidsNear } from '../../../shared/world/map.ts';
import { probe } from '../../../shared/world/solid.ts';
import { type Environment, Grid, noise, pathDistance } from '../../../shared/world/terrain.ts';
import { GRASS_TINT, NOISE, patch, SURFACE, surfaceUniforms } from './shared.ts';

const FAR_CELL = 8;
const step = (a: number, b: number, v: number) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

/** 每平方米一格的地表信息。R 小路，G 草的密度，B 树荫，A 林地 */
function surveyed(e: Environment) {
  const { grid } = e, size = grid.half * 2, data = new Uint8Array(size * size * 4), shade = new Float32Array(size * size), wood = new Float32Array(size * size);
  const seen = new Set<object>();
  for (let x = -grid.half; x < grid.half; x += 8) for (let z = -grid.half; z < grid.half; z += 8) for (const s of solidsNear(e.x + x, z)) {
    if (!s.tree || seen.has(s)) continue;
    seen.add(s);
    const r = s.tree === 'fir' ? 3.2 : 4, cx = s.x - e.x + grid.half, cz = s.z + grid.half;
    for (let j = Math.max(0, Math.floor(cz - r * 2)); j < Math.min(size, cz + r * 2); j++) for (let i = Math.max(0, Math.floor(cx - r * 2)); i < Math.min(size, cx + r * 2); i++) {
      const d = Math.hypot(i + 0.5 - cx, j + 0.5 - cz), k = j * size + i;
      shade[k] = 1 - (1 - shade[k]) * (1 - 0.6 * step(r, 0.3, d));
      wood[k] = Math.min(1, wood[k] + 0.75 * step(r * 2, 0.5, d));
    }
  }
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const x = i + 0.5 - grid.half, z = j + 0.5 - grid.half, k = j * size + i, h = grid.at(x, z);
    const slope = Math.hypot(grid.at(x + 1, z) - grid.at(x - 1, z), grid.at(x, z + 1) - grid.at(x, z - 1)) / 2;
    const path = step(1.9, 0.7, pathDistance(e, x, z) + (noise(x / 2.5, z / 2.5) - 0.5));
    // 人造物脚下不长草
    let open = 1;
    for (const s of solidsNear(e.x + x, z)) if (!s.tree && s.y0 < h + 0.5) open = Math.min(open, step(0.35, 1, probe(s, e.x + x, z).dist));
    const grass = (e.id === 'island' ? step(0.6, 0.95, h) : step(0.75, 1.5, h)) * step(0.85, 0.5, slope) * (1 - path) * open * (1 - 0.65 * wood[k]) * step(100, 60, h) * (0.55 + 0.6 * noise(x / 9, z / 9));
    data.set([path, grass, shade[k], wood[k]].map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255)), k * 4);
  }
  const t = new THREE.DataTexture(data, size, size);
  t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
  return t;
}

function mesh(grid: Grid, material: THREE.Material, hole = 0) {
  const { n, cell, half } = grid, pos = new Float32Array(n * n * 3), nor = new Float32Array(n * n * 3), index: number[] = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const k = (j * n + i) * 3, l = Math.max(0, i - 1), r = Math.min(n - 1, i + 1), u = Math.max(0, j - 1), d = Math.min(n - 1, j + 1);
    pos[k] = i * cell - half; pos[k + 1] = grid.get(i, j); pos[k + 2] = j * cell - half;
    const gx = (grid.get(r, j) - grid.get(l, j)) / ((r - l) * cell), gz = (grid.get(i, d) - grid.get(i, u)) / ((d - u) * cell), m = 1 / Math.hypot(gx, 1, gz);
    nor[k] = -gx * m; nor[k + 1] = m; nor[k + 2] = -gz * m;
  }
  // 对角线方向须与 Grid.at 一致
  const inside = (i: number) => Math.abs(i * cell - half) < hole - 1e-3 && Math.abs((i + 1) * cell - half) < hole - 1e-3;
  for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) {
    if (hole && inside(i) && inside(j)) continue;
    const a = j * n + i, b = a + 1, c = a + n, d = c + 1;
    index.push(a, c, b, b, c, d);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  geo.setIndex(index);
  const m = new THREE.Mesh(geo, material);
  m.receiveShadow = true;
  return m;
}

export interface Ground { group: THREE.Group; survey: THREE.DataTexture; heights: THREE.DataTexture; far: Grid | null }

export function createGround(e: Environment): Ground {
  const group = new THREE.Group(), survey = surveyed(e), { grid } = e, island = e.id === 'island';
  const heights = new THREE.DataTexture(grid.data, grid.n, grid.n, THREE.RedFormat, THREE.FloatType);
  heights.needsUpdate = true;
  const material = new THREE.MeshStandardMaterial({ roughness: 0.95 });
  patch(material, { ...surfaceUniforms(), survey: { value: survey }, half_: { value: grid.half }, shoreLayer: { value: island ? 5 : 3 }, shoreTop: { value: island ? 0.55 : 0.95 }, snowLine: { value: e.id === 'mountain' ? 96 : 1000 } }, [
    ['common', '#include <common>\nvarying vec3 vAt; varying vec3 vUp;'],
    ['begin_vertex', '#include <begin_vertex>\nvAt = position; vUp = normal;'],
  ], [
    ['common', `#include <common>
varying vec3 vAt; varying vec3 vUp; uniform sampler2D survey; uniform float half_, shoreLayer, shoreTop, snowLine;
${NOISE} ${GRASS_TINT} ${SURFACE}
vec3 bumped; float rough, cavity;
/* 按高度混合：石子从草里露出来，而不是半透明叠在一起 */
void over(inout Surface a, Surface b, float w, float soft) { float k = smoothstep(0.0, 1.0, clamp((w * (1.0 + soft) - soft * (1.0 - b.height * 0.7 - (1.0 - a.height) * 0.3)) / max(1.0 - soft * 0.3, 0.01), 0.0, 1.0)); a.color = mix(a.color, b.color, k); a.bump = mix(a.bump, b.bump, k); a.height = mix(a.height, b.height, k); }`],
    ['map_fragment', `{
  vec3 p = vAt, n = normalize(vUp), px = dFdx(vAt), py = dFdy(vAt);
  float dist = length(vViewPosition), away = smoothstep(25.0, 160.0, dist), big = vnoise(p.xz / 14.0), mid = vnoise(p.xz / 2.7);
  vec2 q = max(abs(p.x), abs(p.z)) < half_ - 1.0 ? vec2(1) : vec2(0);
  vec4 info = texture2D(survey, p.xz / (2.0 * half_) + 0.5) * q.x;
  // 远处看不出单棵树之间的地面，用噪声估计林地
  float woods = mix(smoothstep(0.42, 0.62, vnoise(p.xz / 38.0 + 60.0)) * 0.7, info.a, q.x);
  // 两个尺度混用，避免看出重复
  Surface s = planar(GRASS, p.xz * 0.42, px.xz * 0.42, py.xz * 0.42), t = planar(GRASS, p.zx * 0.083 + 0.37, px.zx * 0.083, py.zx * 0.083);
  float lum = mix(dot(s.color, vec3(0.3, 0.6, 0.1)), dot(t.color, vec3(0.3, 0.6, 0.1)), 0.35 + 0.5 * away) / 0.24;
  s.color = grassTint(p.xz) * mix(0.35, 1.0, lum); s.bump *= 1.0 - away * 0.6;
  if (woods > 0.01) { Surface f = planar(FOREST, p.xz * 0.5, px.xz * 0.5, py.xz * 0.5); f.color = mix(f.color, grassTint(p.xz) * 0.5, 0.35); over(s, f, woods * (0.5 + mid * 0.7), 0.6); }
  if (info.r > 0.01) { Surface f = planar(SAND, p.xz * 0.45, px.xz * 0.45, py.xz * 0.45), g = planar(PEBBLES, p.xz * 0.7, px.xz * 0.7, py.xz * 0.7); over(f, g, 0.35 + mid * 0.3, 0.8); f.color *= 0.95; over(s, f, info.r, 0.5); }
  float shore = smoothstep(shoreTop + 0.45, shoreTop - 0.1, p.y + (mid - 0.5) * 0.7 + (big - 0.5) * 0.5);
  if (shore > 0.01) { float k = shoreLayer > 4.0 ? 0.35 : 0.5; Surface f = planar(shoreLayer, p.xz * k, px.xz * k, py.xz * k); if (shoreLayer > 4.0) f.color = f.color * vec3(2.0, 1.95, 1.8); over(s, f, shore, 0.5); }
  float bare = smoothstep(0.80, 0.66, n.y + (mid - 0.5) * 0.13 + (big - 0.5) * 0.12);
  if (bare > 0.01) {
    Surface f = cliff(p, n, px, py, 0.16), g = cliff(p + 3.7, n, px, py, 0.027), far = cliff(p.zyx + 41.0, n.zyx, px.zyx, py.zyx, 0.0058);
    g.color = mix(g.color, far.color, 0.35 + 0.55 * smoothstep(120.0, 600.0, dist)); g.bump = mix(g.bump, far.bump.zyx * 1.3, 0.5);
    // 近的尺度到了远处只剩重复的花纹，逐级淡出
    float gone = smoothstep(35.0, 170.0, dist), dim = smoothstep(200.0, 700.0, dist);
    f.color = mix(f.color, vec3(0.215, 0.21, 0.205), gone); f.height = mix(f.height, 0.5, gone);
    f.color *= mix(1.0, dot(g.color, vec3(0.33)) * 4.4, 0.65 - 0.2 * dim); f.bump = f.bump * (1.0 - gone) + g.bump * (1.2 - 0.5 * dim);
    f.color *= 0.86 + 0.28 * vnoise(vec2(p.y * 0.55 + big * 3.0, big * 4.0)); // 隐约的岩层
    f.color = mix(f.color, grassTint(p.xz) * 1.1, 0.4 * smoothstep(0.5, 0.8, n.y + mid * 0.2) * smoothstep(snowLine, snowLine * 0.5, p.y));
    over(s, f, bare, 0.35);
  }
  float snow = smoothstep(-14.0, 16.0, p.y - snowLine + (big - 0.5) * 12.0 + (fbm(p.xz / 90.0) - 0.5) * 90.0) * smoothstep(0.52, 0.72, n.y + (mid - 0.5) * 0.1 * (1.0 - away) + (fbm(p.xz / 34.0 + p.y / 60.0) - 0.45) * 0.45);
  rough = 0.95;
  if (snow > 0.01) { Surface f = planar(SNOW, p.xz * 0.2, px.xz * 0.2, py.xz * 0.2); f.color = f.color * 0.35 + vec3(0.62, 0.65, 0.70); f.bump *= 0.5; over(s, f, snow, 0.3); }
  // 水边的地面是湿的
  float wet = smoothstep(0.32, 0.02, p.y + (mid - 0.5) * 0.12);
  s.color *= 1.0 - 0.45 * wet; rough = mix(rough, 0.45, wet);
  cavity = (0.55 + 0.45 * smoothstep(0.0, 0.6, s.height)) * (1.0 - 0.45 * info.b);
  s.color *= 1.0 - 0.35 * info.b * smoothstep(30.0, 70.0, dist); // 阴影贴图照不到的远处，用树荫代替
  bumped = normalize(n + s.bump * 0.85);
  diffuseColor.rgb = s.color;
}`],
    ['roughnessmap_fragment', 'float roughnessFactor = rough;'],
    ['normal_fragment_maps', 'normal = normalize((viewMatrix * vec4(bumped, 0.0)).xyz);'],
    ['aomap_fragment', 'reflectedLight.indirectDiffuse *= cavity;'],
  ]);
  group.add(mesh(grid, material));
  let far: Grid | null = null;
  if (!island) {
    const edge = Math.floor((grid.half - 2) / FAR_CELL) * FAR_CELL, half = 126 * FAR_CELL;
    // 与近处重叠的一圈压低一点，藏在近处的地面底下
    far = new Grid(half, FAR_CELL, (x, z) => e.height(x, z) - (Math.max(Math.abs(x), Math.abs(z)) < grid.half + 1 ? 2.5 : 0));
    group.add(mesh(far, material, edge));
  }
  return { group, survey, heights, far };
}

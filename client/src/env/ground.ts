import * as THREE from 'three';
import { solidsNear } from '../../../shared/world/map.ts';
import { probe } from '../../../shared/world/solid.ts';
import { type Environment, Grid, noise, pathDistance } from '../../../shared/world/terrain.ts';
import { GRASS_TINT, natural, SURFACE, surfaceUniforms } from './shared.ts';

const FAR_CELL = 6;
const step = (a: number, b: number, v: number) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

/** 每平方米一格的地表信息。R 小路，G 草的密度，B 树荫，A 林地 */
function surveyed(e: Environment) {
  const coast = e.id === 'coast', { grid } = e, size = grid.half * 2, data = new Uint8Array(size * size * 4), shade = new Float32Array(size * size), wood = new Float32Array(size * size);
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
    for (const s of solidsNear(e.x + x, z)) if (!s.tree && !s.sizes && s.y0 < h + 0.5) open = Math.min(open, step(0.35, 1, probe(s, e.x + x, z).dist));
    const grass = (e.id === 'island' ? step(0.6, 0.95, h) : coast ? step(2.55, 2.85, h) * 0.6 : step(0.75, 1.5, h)) * step(0.85, 0.5, slope) * (1 - path) * open * (1 - 0.65 * wood[k]) * step(100, 60, h) * (0.55 + 0.6 * noise(x / 9, z / 9));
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
  m.castShadow = m.receiveShadow = true; // 山要能把山脚遮住
  return m;
}

export interface Ground { group: THREE.Group; survey: THREE.DataTexture; heights: THREE.DataTexture; far: Grid | null }

export function createGround(e: Environment): Ground {
  const group = new THREE.Group(), survey = surveyed(e), { grid } = e, island = e.id === 'island', coast = e.id === 'coast';
  const heights = new THREE.DataTexture(grid.data, grid.n, grid.n, THREE.RedFormat, THREE.FloatType);
  heights.needsUpdate = true;
  const material = new THREE.MeshStandardMaterial({ roughness: 0.95 });
  natural(material, { ...surfaceUniforms(), survey: { value: survey }, half_: { value: grid.half }, shoreLayer: { value: island || coast ? 7 : 5 }, shoreTop: { value: coast ? 1.05 : island ? 0.55 : 0.95 }, snowLine: { value: e.id === 'mountain' ? 96 : 1000 } }, [
    ['common', 'varying vec3 vUp;'],
    ['begin_vertex', '#include <begin_vertex>\nvAt = position; vUp = normal;'],
  ], [
    ['common', `varying vec3 vUp; uniform sampler2D survey; uniform float half_, shoreLayer, shoreTop, snowLine;
${GRASS_TINT} ${SURFACE}
vec3 bumped; float rough, cavity;
/* 按高度混合：石子从草里露出来，而不是半透明叠在一起 */
void over(inout Surface a, Surface b, float w, float soft) { float k = smoothstep(0.0, 1.0, clamp((w * (1.0 + soft) - soft * (1.0 - b.height * 0.7 - (1.0 - a.height) * 0.3)) / max(1.0 - soft * 0.3, 0.01), 0.0, 1.0)); a.color = mix(a.color, b.color, k); a.bump = mix(a.bump, b.bump, k); a.height = mix(a.height, b.height, k); }`],
    ['map_fragment', `{
  vec3 p = vAt, n = normalize(vUp), px = dFdx(vAt), py = dFdy(vAt);
  float dist = length(vViewPosition), away = smoothstep(20.0, 140.0, dist), big = vnoise(p.xz / 14.0), mid = vnoise(p.xz / 2.7);
  float inside = max(abs(p.x), abs(p.z)) < half_ - 1.0 ? 1.0 : 0.0;
  vec4 info = texture2D(survey, p.xz / (2.0 * half_) + 0.5) * inside;
  // 远处看不出单棵树之间的地面，用噪声估计林地
  float woods = mix(smoothstep(0.42, 0.62, vnoise(p.xz / 38.0 + 60.0)) * 0.7, info.a, inside);
  // 草地：照片保留自己的明暗和枯叶，只把平均颜色对到草叶上
  vec3 tint = grassTint(p.xz);
  Surface s = varied(GRASS, p.xz, 0.42, px.xz, py.xz), t = planar(GRASS, p.zx * 0.071 + 0.37, px.zx * 0.071, py.zx * 0.071);
  s.color *= tint / vec3(0.150, 0.146, 0.050); s.color *= mix(1.0, grey(t.color) / 0.133, 0.35 + 0.45 * away);
  s.bump = s.bump * (1.0 - away) + t.bump * 0.8 * away;
  if (woods > 0.01) { Surface f = varied(FOREST, p.xz, 0.5, px.xz, py.xz); f.color = mix(f.color, vec3(grey(f.color)), 0.25) * 1.25; over(s, f, woods * (0.55 + mid * 0.7), 0.6); }
  if (info.r > 0.01) { // 踩出来的路：土里嵌着碎石
    Surface f = varied(SCREE, p.xz, 0.34, px.xz, py.xz), g = planar(PEBBLES, p.xz * 0.85, px.xz * 0.85, py.xz * 0.85); g.color *= 1.5;
    f.color = mix(f.color, vec3(grey(f.color)) * vec3(1.12, 1.0, 0.84), 0.6) * 1.5; over(f, g, 0.1 + mid * 0.35, 0.8); over(s, f, info.r, 0.6);
  }
  float shore = smoothstep(shoreTop + 0.45, shoreTop - 0.1, p.y + (mid - 0.5) * 0.7 + (big - 0.5) * 0.5);
  if (shore > 0.01) { Surface f = varied(shoreLayer, p.xz, shoreLayer > 6.0 ? 0.35 : 0.42, px.xz, py.xz); f.color *= shoreLayer > 6.0 ? vec3(2.0, 1.95, 1.9) : vec3(1.55); over(s, f, shore, 0.5); }
  // 坡上先是碎石，再陡就露出岩壁
  float slope = n.y + (mid - 0.5) * 0.13 + (big - 0.5) * 0.12, high = smoothstep(snowLine * 0.25, snowLine * 0.8, p.y);
  float loose = smoothstep(0.90 + 0.06 * high, 0.76, slope) * (1.0 - info.g * 0.5);
  if (loose > 0.01 && dist < 420.0) { Surface f = varied(SCREE, p.xz, 0.26, px.xz, py.xz); f.color = mix(vec3(grey(f.color)), f.color, 0.4) * vec3(1.65, 1.6, 1.6); over(s, f, loose * 0.8, 0.7); }
  float bare = smoothstep(0.80, 0.66, slope);
  if (bare > 0.01) {
    float gone = smoothstep(45.0, 190.0, dist), dim = smoothstep(120.0, 600.0, dist);
    // 三个尺度：手掌大的纹理、岩壁的裂隙、整面山的沟壑；近的到了远处只剩重复的花纹，逐级淡出
    vec3 twist = 16.0 * vec3(vnoise(p.xz / 47.0 + p.y / 71.0), vnoise(p.zx / 53.0 + 8.0), vnoise(p.xy / 49.0 + 3.0)); // 扭一扭，看不出成排的重复
    Surface g = cliff(CLIFF, p + twist, n, px, py, 0.036), far = cliff(CLIFF, p.zyx + twist * 2.0 + 41.0, n.zyx, px.zyx, py.zyx, 0.0088);
    Surface f = Surface(vec3(0.145), vec3(0), 0.5);
    if (gone < 1.0) { Surface c = cliff(ROCK, p, n, px, py, 0.19); f.color = mix(mix(vec3(grey(c.color)), c.color, 0.5), f.color, gone); f.bump = c.bump * (1.0 - gone); f.height = mix(c.height, 0.5, gone); }
    float shape = mix(grey(g.color), grey(far.color), 0.35 + 0.5 * dim) / 0.083;
    vec3 stain = mix(g.color, far.color, 0.5); stain /= max(grey(stain), 0.01); // 苔藓和铁锈的颜色
    f.color *= mix(1.0, shape, 0.85) * mix(vec3(1), stain, 0.3) * 1.45;
    f.color *= 0.8 + 0.4 * vnoise(vec2(p.y * 0.42 + big * 3.0, big * 4.0)); // 隐约的岩层
    f.bump += g.bump * (1.1 - 0.7 * dim) + far.bump.zyx * 1.2;
    f.height = mix(f.height, g.height, 0.4);
    f.color = mix(f.color, tint * 0.9, 0.55 * smoothstep(0.5, 0.8, n.y + mid * 0.2) * (1.0 - high));
    over(s, f, bare, 0.35);
  }
  rough = 0.95;
  float snow = smoothstep(-14.0, 16.0, p.y - snowLine + (big - 0.5) * 12.0 + (fbm(p.xz / 90.0) - 0.5) * 90.0) * smoothstep(0.50, 0.70, n.y + s.bump.y * 0.1 + (mid - 0.5) * 0.1 * (1.0 - away) + (fbm(p.xz / 34.0 + p.y / 60.0) - 0.45) * 0.45);
  if (snow > 0.01) { Surface f = varied(SNOW, p.xz, 0.16, px.xz, py.xz); f.color = mix(vec3(0.72, 0.75, 0.80), f.color * 3.6, 0.5); f.bump = f.bump * 0.6 + s.bump * 0.25; over(s, f, snow, 0.35); rough = mix(rough, 0.6, snow); }
  // 水边的地面是湿的
  float wet = smoothstep(${coast ? '0.95' : '0.32'}, ${coast ? '0.35' : '0.02'}, p.y + (mid - 0.5) * 0.12); // 海岸：湿痕到潮水会涨到的高度
  s.color *= 1.0 - 0.5 * wet; rough = mix(rough, 0.35, wet);
  cavity = (0.5 + 0.5 * smoothstep(0.05, 0.6, s.height)) * (1.0 - 0.5 * info.b) * openSky(p);
  bumped = normalize(n + s.bump * 1.1);
  diffuseColor.rgb = s.color;
}`],
    ['roughnessmap_fragment', 'float roughnessFactor = rough;'],
    ['normal_fragment_maps', 'normal = normalize((viewMatrix * vec4(bumped, 0.0)).xyz);'],
    ['aomap_fragment', 'reflectedLight.indirectDiffuse *= cavity; reflectedLight.indirectSpecular *= cavity; reflectedLight.directDiffuse *= 0.72 + 0.28 * cavity;'],
  ]);
  group.add(mesh(grid, material));
  let far: Grid | null = null;
  if (!island) {
    const edge = Math.floor((grid.half - 2) / FAR_CELL) * FAR_CELL, half = 168 * FAR_CELL;
    // 与近处重叠的一圈压低一点，藏在近处的地面底下
    far = new Grid(half, FAR_CELL, (x, z) => e.height(x, z) - (Math.max(Math.abs(x), Math.abs(z)) < grid.half + 1 ? 2.5 : 0));
    group.add(mesh(far, material, edge));
  }
  return { group, survey, heights, far };
}

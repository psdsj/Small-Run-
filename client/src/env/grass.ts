// 脚下的草和杂草。位置都在顶点着色器里算：格子跟着镜头循环，高度直接读地形，所以走动时没有额外开销。
import * as THREE from 'three';
import type { Environment } from '../../../shared/world/terrain.ts';
import type { Ground } from './ground.ts';
import { random } from './scatter.ts';
import { cutout, GRASS_TINT, natural, nature, NOISE } from './shared.ts';

/** 顶点着色器共用：随镜头滚动的格子、地面高度、风 */
const FIELD = `attribute vec4 spot; uniform float time; uniform vec2 center, ahead; uniform highp sampler2D heights; uniform sampler2D survey; uniform vec3 area; ${NOISE} ${GRASS_TINT}
float ground(vec2 p) {
  vec2 g = clamp((p + area.z) / area.y, vec2(0), vec2(area.x - 1.01)); ivec2 i = ivec2(floor(g)); vec2 f = fract(g);
  float a = texelFetch(heights, i, 0).r, b = texelFetch(heights, i + ivec2(1, 0), 0).r, c = texelFetch(heights, i + ivec2(0, 1), 0).r, d = texelFetch(heights, i + ivec2(1, 1), 0).r;
  return f.x + f.y <= 1.0 ? a + (b - a) * f.x + (c - a) * f.y : d + (c - d) * (1.0 - f.x) + (b - d) * (1.0 - f.y);
}
vec4 surveyAt(vec2 p) { return texture2D(survey, clamp(p / (2.0 * area.z) + 0.5, 0.0, 1.0)) * step(max(abs(p.x), abs(p.y)), area.z - 3.0); }
/* 一阵阵的风从草面上扫过去 */
vec2 windAt(vec2 p) { float g = vnoise(p / 9.0 - time * vec2(0.55, 0.3)); return vec2(0.8, 0.45) * (g * g * 1.5 - 0.1 + 0.12 * sin(time * 4.0 + p.x * 2.1 + p.y * 1.3)); }`;
/** 格子的中心往镜头前方移 shift 米，少画身后看不见的；border 在格子边缘为 0 */
const wrap = (size: number, shift: number) => `vec2 mid = center + ahead * ${shift.toFixed(1)}, cell = (fract(spot.xy - mid / ${size.toFixed(1)}) - 0.5) * ${size.toFixed(1)} + mid; float dist = distance(cell, center), border = smoothstep(${(size / 2).toFixed(1)}, ${(size * 0.36).toFixed(1)}, distance(cell, mid));`;
const ONE_SIDED = 'float faceDirection = 1.0; vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;';
/** 草叶透光；根部照不到光 */
const THIN = (glow: number) => `#include <lights_fragment_end>
{ vec3 L = normalize((viewMatrix * vec4(sunDir, 0.0)).xyz); float back = max(dot(-normalize(vViewPosition), L), 0.0);
reflectedLight.directDiffuse += diffuseColor.rgb * vec3(1.15, 1.15, 0.6) * sunColor * sunShadow * vRise * (0.12 + ${glow.toFixed(2)} * pow(back, 3.0)) * (1.0 - 0.8 * night);
reflectedLight.directDiffuse *= mix(0.35, 1.0, vRise); reflectedLight.indirectDiffuse *= mix(0.4, 1.0, vRise) * openSky(vAt); }`;

interface Layer { size: number; count: number; blades: number; joints: number; shift: number; inner: number; thick: number }
/** 近处一圈细而密，外面一圈宽而疏 */
const LAYERS: Layer[] = [
  { size: 15, count: 18000, blades: 6, joints: 3, shift: 4.5, inner: 0, thick: 0.0032 },
  { size: 62, count: 44000, blades: 4, joints: 2, shift: 21, inner: 6, thick: 0.0042 },
];

export function createGrass(e: Environment, ground: Ground) {
  const center = { value: new THREE.Vector2() }, ahead = { value: new THREE.Vector2() }, group = new THREE.Group();
  const uniforms = { time: nature.time, center, ahead, heights: { value: ground.heights }, survey: { value: ground.survey }, area: { value: new THREE.Vector3(e.grid.n, e.grid.cell, e.grid.half) } };
  const parts: { geo: THREE.InstancedBufferGeometry; count: number }[] = [];
  const add = (geo: THREE.InstancedBufferGeometry, material: THREE.Material, count: number, seed: number) => {
    const spots = new Float32Array(count * 4), r = random(seed);
    for (let i = 0; i < spots.length; i++) spots[i] = r();
    geo.setAttribute('spot', new THREE.InstancedBufferAttribute(spots, 4));
    geo.instanceCount = count;
    const mesh = new THREE.Mesh(geo, material);
    mesh.frustumCulled = false; mesh.receiveShadow = true;
    parts.push({ geo, count }); group.add(mesh);
  };

  LAYERS.forEach(({ size, count, blades, joints, shift, inner, thick }, l) => {
    const geo = new THREE.InstancedBufferGeometry(), pos: number[] = [], index: number[] = [];
    for (let b = 0; b < blades; b++) { // x 为左右，y 为沿草叶的位置，z 为第几片
      const first = pos.length / 3;
      for (let j = 0; j < joints; j++) { const y = j / joints; pos.push(-1, y, b, 1, y, b); }
      pos.push(0, 1, b);
      for (let j = 0; j < joints; j++) { const k = first + j * 2; if (j < joints - 1) index.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); else index.push(k, k + 1, k + 2); }
    }
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    geo.setIndex(index);
    const material = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
    natural(material, uniforms, [
      ['common', `varying vec3 vBlade; varying float vRise; ${FIELD}`],
      ['beginnormal_vertex', `
${wrap(size, shift)}
float fade = border${inner ? ` * smoothstep(${(inner * 0.5).toFixed(1)}, ${inner.toFixed(1)}, dist)` : ''};
vec4 info = surveyAt(cell);
float one = fract(spot.w * 7.0 + position.z * 0.37), clump = vnoise(cell / 1.3) * 0.6 + vnoise(cell / 5.0) * 0.7;
float grow = smoothstep(spot.z * 0.9, spot.z * 0.9 + 0.12, info.g) * fade;
float tall = (0.07 + 0.25 * one * one) * (0.35 + 1.0 * clump) * grow;
float turn = spot.w * 40.0 + position.z * 2.4; vec2 dir = vec2(cos(turn), sin(turn)), side = vec2(-dir.y, dir.x);
vec2 at = cell + dir * (0.015 + 0.06 * fract(turn * 3.7));
vec2 bend = dir * (0.25 + 0.75 * fract(turn * 1.7)) + windAt(cell);
vec3 objectNormal = normalize(vec3(side.x * position.x * 0.45 - bend.x * position.y * 0.35, 1.0, side.y * position.x * 0.45 - bend.y * position.y * 0.35));`],
      ['begin_vertex', `
float up = position.y;
vec3 transformed = vec3(at.x, ground(cell) - 0.02 + tall * up * (1.0 - 0.22 * up * length(bend)), at.y);
transformed.xz += side * position.x * (${thick.toFixed(4)} + 0.00105 * dist) * (1.0 - up * 0.55) * step(0.001, grow) + bend * tall * up * up;
vAt = transformed; vRise = up;
float dry = step(0.86, fract(spot.w * 31.0 + position.z * 0.61)); // 混着几根枯草
vBlade = mix(grassTint(cell) * mix(0.8, 1.55, up) * (0.75 + 0.5 * fract(spot.w * 13.0 + position.z * 0.23)), vec3(0.40, 0.34, 0.19), dry * 0.75);`],
    ], [
      ['common', 'varying vec3 vBlade; varying float vRise;'],
      ['map_fragment', 'diffuseColor.rgb = vBlade;'],
      ['normal_fragment_begin', ONE_SIDED],
      ['lights_fragment_end', THIN(0.8)],
    ]);
    add(geo, material, count, 77 + l);
  });

  // ---------- 杂草、蕨和野花：两片交叉的照片。贴图 4×2 格，编号见 KIND ----------
  const { map } = cutout('undergrowth'), geo = new THREE.InstancedBufferGeometry(), pos: number[] = [], uv: number[] = [], index: number[] = [];
  for (let k = 0; k < 2; k++) { for (const [u, v] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { pos.push(k ? 0 : u - 0.5, v, k ? u - 0.5 : 0); uv.push(u, v); } index.push(...[0, 1, 2, 2, 1, 3].map((i) => i + k * 4)); }
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); geo.setIndex(index);
  const material = new THREE.MeshLambertMaterial({ map, alphaTest: 0.35, alphaToCoverage: true, side: THREE.DoubleSide }), SIZE = 56;
  natural(material, uniforms, [
    ['common', `varying float vRise, vLeafy; varying vec3 vTint; ${FIELD}`],
    ['uv_vertex', `
${wrap(SIZE, 19)}
vec4 info = surveyAt(cell);
float pick = fract(spot.w * 17.0), patch_ = vnoise(cell / 6.0 + 20.0), woods = info.a;
/* 0 高草 1、7 草丛 2、3 蕨 4 白屈菜 5 蒲公英 6 灌木枝 */
float kind = pick < 0.45 ? 1.0 : pick < 0.72 ? 7.0 : 0.0, wide = 0.55;
if (woods > 0.25 && pick < 0.5) { kind = pick < 0.25 ? 2.0 : 3.0; wide = 0.95; }
else if (woods < 0.4 && patch_ > 0.6 && pick < 0.75) { kind = pick < 0.4 ? 4.0 : 5.0; wide = 0.34; }
else if (pick > 0.95) { kind = 6.0; wide = 0.7; }
float want = kind > 1.5 && kind < 3.5 ? 0.55 * woods : info.g * (kind > 3.5 && kind < 5.5 ? 0.8 : 0.5);
float grow = step(spot.z, want) * border;
wide *= (0.7 + 0.7 * fract(spot.w * 91.0)) * grow;
vMapUv = (vec2(mod(kind, 4.0), floor(kind / 4.0)) + vec2(uv.x * 0.98 + 0.01, 1.0 - uv.y * 0.98 - 0.01)) / vec2(4.0, 2.0);`],
    ['begin_vertex', `
float turn = spot.w * 60.0; vec2 q = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * position.xz;
vec3 transformed = vec3(cell.x + q.x * wide, ground(cell) - 0.03 + position.y * wide, cell.y + q.y * wide);
transformed.xz += windAt(cell) * position.y * position.y * wide * 0.35;
vAt = transformed; vRise = smoothstep(0.0, 0.45, position.y); vLeafy = kind > 1.5 && kind < 6.5 ? 1.0 : 0.0; vTint = grassTint(cell);`],
  ], [
    ['common', 'varying float vRise, vLeafy; varying vec3 vTint;'],
    ['map_fragment', `diffuseColor = texture2D(map, vMapUv);
{ vec2 g = fwidth(vMapUv) * vec2(2048.0, 1024.0); diffuseColor.a *= 1.0 + 0.35 * max(0.0, log2(max(max(g.x, g.y), 1.0))); }
diffuseColor.rgb = mix(vTint * dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1)) / 0.045, diffuseColor.rgb * vec3(1.55, 1.5, 1.2), vLeafy); // 草丛跟着草地的颜色走，花和蕨用照片原色`],
    ['normal_fragment_begin', ONE_SIDED],
    ['lights_fragment_end', THIN(0.7)],
  ]);
  add(geo, material, 11500, 5);

  return {
    group,
    follow: (x: number, z: number, look: THREE.Vector3) => { center.value.set(x, z); ahead.value.set(look.x, look.z); },
    setDensity: (k: number) => parts.forEach(({ geo, count }) => { geo.instanceCount = Math.round(count * k); }),
  };
}

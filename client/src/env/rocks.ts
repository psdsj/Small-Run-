import * as THREE from 'three';
import rockA from '../../assets/rock_07.json';
import rockB from '../../assets/rock_09.json';
import { solids } from '../../../shared/world/map.ts';
import type { Solid } from '../../../shared/world/solid.ts';
import { type Environment, SPACING } from '../../../shared/world/terrain.ts';
import { place, random, scatter } from './scatter.ts';
import { GRASS_TINT, natural, SURFACE, surfaceUniforms } from './shared.ts';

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
  natural(material, surfaceUniforms(), [
    ['common', 'varying vec3 vUp;'],
    ['begin_vertex', '#include <begin_vertex>\nvAt = (instanceMatrix * vec4(position, 1.0)).xyz; vUp = normalize(mat3(instanceMatrix) * (normal / vec3(dot(instanceMatrix[0].xyz, instanceMatrix[0].xyz), dot(instanceMatrix[1].xyz, instanceMatrix[1].xyz), dot(instanceMatrix[2].xyz, instanceMatrix[2].xyz))));'],
  ], [
    ['common', `varying vec3 vUp; ${GRASS_TINT} ${SURFACE}\nvec3 bumped; float rough, cavity;`],
    ['map_fragment', `{
  vec3 n = normalize(vUp); vec3 px = dFdx(vAt), py = dFdy(vAt); Surface s = cliff(ROCK, vAt, n, px, py, 0.4), g = cliff(CLIFF, vAt + 9.0, n, px, py, 0.13);
  s.color = mix(vec3(grey(s.color)), s.color, 0.6) * mix(1.0, grey(g.color) / 0.083, 0.6) * 1.35; s.bump += g.bump * 0.7;
  float mossy = smoothstep(0.62, 0.95, n.y + (vnoise(vAt.xz * 2.1) - 0.5) * 0.7) * smoothstep(0.5, 1.4, vAt.y) * 0.65;
  s.color = mix(s.color, grassTint(vAt.xz) * (0.5 + 0.6 * s.height), mossy);
  float wet = smoothstep(0.3, 0.05, vAt.y + (vnoise(vAt.xz * 3.0) - 0.5) * 0.15);
  diffuseColor.rgb = s.color * (1.15 - 0.4 * wet); rough = mix(0.92, 0.35, wet); cavity = (0.5 + 0.5 * smoothstep(0.05, 0.6, s.height)) * (0.45 + 0.55 * smoothstep(-0.5, 0.5, n.y)) * openSky(vAt);
  bumped = normalize(n + s.bump);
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
  lists.forEach((list, i) => scatter(group, stone([rockA, rockB][i]), material, list, 40, true));
  return group;
}

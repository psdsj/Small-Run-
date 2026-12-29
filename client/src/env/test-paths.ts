// 试听脚步声用的路面的顶面（仅 DEV_TOOLS）。位置见 shared/world/test-paths.ts，照片材质和颜色与 ground.ts 里对应的地面相同。
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Ground } from '../../../shared/world/solid.ts';
import { testPaths } from '../../../shared/world/test-paths.ts';
import { GRASS_TINT, natural, SURFACE, surfaceUniforms } from './shared.ts';

/** 材质的编号（见 shared.ts 的 SURFACE）、铺的疏密、颜色的倍数；石板用建筑的纯色，不用铺 */
const LOOKS: Partial<Record<Ground, [layer: number, scale: number, tint: number[]]>> = {
  grass: [0, 0.42, [1, 1, 1]], forest: [1, 0.5, [1.25, 1.25, 1.25]], gravel: [4, 0.34, [1.6, 1.45, 1.25]], sand: [7, 0.35, [2, 1.95, 1.9]], rock: [2, 0.4, [1.5, 1.5, 1.5]], water: [5, 0.42, [0.35, 0.75, 0.85]],
};

export function createTestPaths() {
  const tops = testPaths.flatMap((s) => {
    const look = LOOKS[s.ground!];
    if (!look) return [];
    const [layer, scale, tint] = look, geo = new THREE.PlaneGeometry(s.hx * 2, s.hz * 2).rotateX(-Math.PI / 2).translate(s.x, s.y1 + 0.003, s.z);
    const each = (name: string, values: number[]) => geo.setAttribute(name, new THREE.Float32BufferAttribute(Array.from({ length: 4 }, () => values).flat(), values.length));
    each('look', [layer, scale, s.ground === 'water' ? 1 : 0]); each('tint', tint);
    return [geo];
  });
  const material = new THREE.MeshStandardMaterial({ polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }); // 紧贴着方块的顶面，远处也不能闪
  natural(material, surfaceUniforms(), [
    ['common', 'attribute vec3 look, tint; varying vec3 vLook, vTint;'],
    ['begin_vertex', '#include <begin_vertex>\nvAt = position; vLook = look; vTint = tint;'],
  ], [
    ['common', `varying vec3 vLook, vTint; ${GRASS_TINT} ${SURFACE}\nvec3 bumped; float rough;`],
    ['map_fragment', `{
  float layer = floor(vLook.x + 0.5); Surface s = varied(layer, vAt.xz, vLook.y, dFdx(vAt.xz), dFdy(vAt.xz));
  if (layer == GRASS) s.color *= grassTint(vAt.xz) / vec3(0.150, 0.146, 0.050);
  diffuseColor.rgb = s.color * vTint; rough = mix(0.95, 0.12, vLook.z);
  vec2 ripple = vec2(sin(vAt.z * 9.0 + time * 1.7 + vAt.x * 3.0), sin(vAt.x * 11.0 - time * 1.3 + vAt.z * 4.0)) * 0.035;
  bumped = normalize(vec3(0.0, 1.0, 0.0) + mix(s.bump, vec3(ripple.x, 0.0, ripple.y), vLook.z));
}`],
    ['roughnessmap_fragment', 'float roughnessFactor = rough;'],
    ['normal_fragment_maps', 'normal = normalize((viewMatrix * vec4(bumped, 0.0)).xyz);'],
  ]);
  const mesh = new THREE.Mesh(mergeGeometries(tops), material);
  mesh.receiveShadow = true;
  return mesh;
}

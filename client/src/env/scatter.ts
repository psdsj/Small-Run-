// 摆放大量相同物体的工具。
import * as THREE from 'three';

/** 固定种子的随机数：每次进来看到的都一样 */
export function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 按 tile 米见方的方块分组的实例 */
export function scatter(group: THREE.Group, geometry: THREE.BufferGeometry, material: THREE.Material, list: THREE.Matrix4[], tile: number, shadow: boolean) {
  const tiles = new Map<string, THREE.Matrix4[]>();
  for (const m of list) {
    const k = tile === Infinity ? '' : `${Math.floor(m.elements[12] / tile)},${Math.floor(m.elements[14] / tile)}`, t = tiles.get(k);
    if (t) t.push(m); else tiles.set(k, [m]);
  }
  for (const t of tiles.values()) {
    const mesh = new THREE.InstancedMesh(geometry, material, t.length);
    t.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.castShadow = shadow; mesh.receiveShadow = true;
    group.add(mesh);
  }
}
export const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);
export const place = (x: number, y: number, z: number, yaw: number, sx: number, sy: number, sz = sx) =>
  new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromAxisAngle(UP, yaw), V(sx, sy, sz));


import * as THREE from 'three';
import { CELL, GLASS, GRID_N, gridHeight, GROUND, HALF, NIGHT_FROM, ROOF, ROOMS, solids, WATER } from '../../shared/level.ts';

const SKY = '#a9d6e5', CLOUD = '#e9f4f7';
const flat = (color: THREE.ColorRepresentation) => new THREE.MeshLambertMaterial({ color, flatShading: true });

function terrain() {
  const geo = new THREE.BufferGeometry(), pos: number[] = [], col: number[] = [];
  const sand = new THREE.Color('#ead9a8'), grass = new THREE.Color('#9cbf6b'), high = new THREE.Color('#7fa65a'), c = new THREE.Color();
  const tri = (...v: [number, number][]) => {
    const h = v.map(([i, j]) => gridHeight(i, j)), avg = (h[0] + h[1] + h[2]) / 3;
    if (avg < 0.55) c.copy(sand); else c.copy(grass).lerp(high, Math.min(1, (avg - 0.8) / 4));
    v.forEach(([i, j], n) => { pos.push(i * CELL - HALF, h[n], j * CELL - HALF); col.push(c.r, c.g, c.b); });
  };
  // 对角线方向须与 terrainHeight 一致
  for (let j = 0; j < GRID_N - 1; j++) for (let i = 0; i < GRID_N - 1; i++) {
    tri([i, j], [i, j + 1], [i + 1, j]);
    tri([i + 1, j], [i, j + 1], [i + 1, j + 1]);
  }
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }));
  mesh.receiveShadow = true;
  return mesh;
}

/** 每种形状+颜色合并成一个 InstancedMesh。 */
function instances(geo: THREE.BufferGeometry, color: string, matrices: THREE.Matrix4[]) {
  const mesh = new THREE.InstancedMesh(geo, color === CLOUD ? new THREE.MeshBasicMaterial({ color, fog: false }) : flat(color), matrices.length);
  matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

export function createWorld() {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(SKY);
  scene.fog = new THREE.Fog(SKY, 50, 170);
  const ambient = new THREE.HemisphereLight('#dff3ff', '#b9a77c', 1.9);
  scene.add(ambient);
  const sun = new THREE.DirectionalLight('#fff1d6', 2.4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -28, right: 28, top: 28, bottom: -28, near: 1, far: 120 });
  sun.shadow.normalBias = 0.04;
  scene.add(sun, sun.target, terrain());

  const water = new THREE.Mesh(new THREE.CircleGeometry(400, 48).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: '#4f9fc0', transparent: true, opacity: 0.82 }));
  water.position.y = WATER;
  scene.add(water);

  const box = new THREE.BoxGeometry(2, 1, 2), cyl = new THREE.CylinderGeometry(1, 1, 1, 24), rock = new THREE.CylinderGeometry(0.8, 1, 1, 7);
  // 楔形：由方盒把 +Z 侧的顶边压到底部得到
  const ramp = box.clone();
  const p = ramp.getAttribute('position');
  for (let i = 0; i < p.count; i++) if (p.getY(i) > 0 && p.getZ(i) > 0) p.setY(i, -0.5);
  ramp.computeVertexNormals();

  const groups = new Map<string, { geo: THREE.BufferGeometry; color: string; list: THREE.Matrix4[] }>();
  const put = (geo: THREE.BufferGeometry, color: string, m: THREE.Matrix4) => {
    const k = geo.uuid + color, g = groups.get(k);
    if (g) g.list.push(m); else groups.set(k, { geo, color, list: [m] });
  };
  const up = new THREE.Vector3(0, 1, 0), crown = new THREE.IcosahedronGeometry(1, 1);
  const at = (x: number, y: number, z: number, yaw: number, sx: number, sy: number, sz: number) =>
    new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(up, yaw), new THREE.Vector3(sx, sy, sz));
  solids.forEach((s, i) => {
    if (s.glass) return;
    const geo = s.kind === 'box' ? box : s.kind === 'ramp' ? ramp : s.color === '#a9a29a' ? rock : cyl;
    put(geo, s.color, at(s.x, (s.y0 + s.y1) / 2, s.z, s.yaw || (geo === rock ? i : 0), s.hx, s.y1 - s.y0, s.kind === 'cyl' ? s.hx : s.hz));
    if (s.tree) {
      const r = 1 + (i % 5) * 0.16;
      put(crown, i % 3 ? '#4f8a5b' : '#6d9a4a', at(s.x, s.y1 + r * 0.6, s.z, i, r, r * 1.15, r));
    }
  });
  for (let i = 0; i < 14; i++) {
    const a = i * 2.4, r = 90 + (i % 4) * 14;
    for (let j = 0; j < 3; j++) put(crown, CLOUD, at(Math.cos(a) * r + j * 7 - 7, 38 + (i % 3) * 7, Math.sin(a) * r + (j % 2) * 3, j, 6 - Math.abs(j - 1) * 2, 2.2, 4));
  }
  const clouds: THREE.MeshBasicMaterial[] = [];
  for (const g of groups.values()) {
    const mesh = instances(g.geo, g.color, g.list);
    if (mesh.material instanceof THREE.MeshBasicMaterial) { clouds.push(mesh.material); mesh.castShadow = false; }
    scene.add(mesh);
  }

  // 隔音房间：顶上一盏常亮的灯，夜里也能写字
  for (const { side } of ROOMS) {
    const lamp = new THREE.PointLight('#fff0d8', 5, 6, 1.2), shade = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.05, 24), new THREE.MeshBasicMaterial({ color: '#fff6e2' }));
    lamp.position.set(side * 2.4, ROOF - 0.4, GLASS.z);
    shade.position.set(side * 2.4, ROOF - 0.03, GLASS.z);
    scene.add(lamp, shade);
  }

  const flag = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.8, 0.04), flat('#f2c14e'));
  flag.position.set(0.75, 6.1, -18);
  flag.castShadow = true;
  scene.add(flag);

  let light = new THREE.Vector3(24, 40, 18);
  /** 阴影范围跟随玩家；按整米对齐以减少边缘闪烁。 */
  const follow = (v: { x: number; y: number; z: number }) => {
    sun.target.position.set(Math.round(v.x), Math.round(v.y), Math.round(v.z));
    sun.position.copy(sun.target.position).add(light);
  };

  const smooth = (a: number, b: number, v: number) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
  const sky = scene.background as THREE.Color, mixed = new THREE.Color();
  const day = { sky: new THREE.Color(SKY), sun: new THREE.Color('#fff1d6') }, dusk = { sky: new THREE.Color('#e9a77c'), sun: new THREE.Color('#ffb070') };
  const dark = { sky: new THREE.Color('#10192e'), sun: new THREE.Color('#8fb0ff') };
  /** 设置时刻（0–1，0 为清晨），返回夜晚的程度（0–1）。 */
  const setTime = (t: number) => {
    const night = smooth(NIGHT_FROM - 0.04, NIGHT_FROM + 0.03, t) * (1 - smooth(0.96, 1, t));
    const glow = Math.max(smooth(NIGHT_FROM - 0.12, NIGHT_FROM - 0.04, t) * (1 - smooth(NIGHT_FROM - 0.02, NIGHT_FROM + 0.04, t)), t < 0.06 ? 1 - t / 0.06 : 0, smooth(0.95, 1, t));
    sky.copy(day.sky).lerp(dark.sky, night).lerp(dusk.sky, glow * 0.75);
    scene.fog!.color.copy(sky);
    sun.color.copy(day.sun).lerp(dark.sun, night).lerp(dusk.sun, glow);
    sun.intensity = 2.4 - 2.05 * night;
    ambient.intensity = 1.9 - 1.68 * night;
    for (const c of clouds) c.color.copy(mixed.set(CLOUD)).lerp(sky, night * 0.85 + glow * 0.3);
    const a = (t / NIGHT_FROM) * Math.PI; // 太阳白天自东向西；夜里月亮停在高处
    light = night > 0.5 ? new THREE.Vector3(-14, 42, 20) : new THREE.Vector3(Math.cos(a) * 36, 14 + 30 * Math.sin(a), 18);
    return night;
  };
  return { scene, follow, setTime };
}

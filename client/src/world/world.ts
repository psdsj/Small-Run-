import * as THREE from 'three';
import { NIGHT_FROM } from '../../../shared/world/day.ts';
import { solids } from '../../../shared/world/map.ts';
import { environmentAt } from '../../../shared/world/terrain.ts';
import { type Backdrop, createBackdrop, FOG } from '../env/index.ts';
import { loadSurfaces, nature, warmUp } from '../env/shared.ts';
import { createSky } from '../env/sky.ts';
import { lighting, SHADER_BASE } from './lighting.ts';

const flat = (color: THREE.ColorRepresentation) => new THREE.MeshLambertMaterial({ color, flatShading: true });

/** 每种形状+颜色合并成一个 InstancedMesh。 */
function instances(geo: THREE.BufferGeometry, color: string, matrices: THREE.Matrix4[]) {
  const mesh = new THREE.InstancedMesh(geo, flat(color), matrices.length);
  matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

/** 阴影范围的一半（米）；光源放得很远，山才能遮住山脚下的人 */
const SHADOW_REACH = 64, SHADOW_SIZE = [1024, 2048, 4096], SUN_AWAY = 900;

export function createWorld(renderer: THREE.WebGLRenderer) {
  const scene = new THREE.Scene(), fog = scene.fog = new THREE.FogExp2('#ffffff', FOG.island), sky = createSky();
  const ambient = new THREE.HemisphereLight('#dff3ff', '#b9a77c', 1);
  const sun = new THREE.DirectionalLight('#fff1d6', 1);
  sun.castShadow = true;
  Object.assign(sun.shadow.camera, { left: -SHADOW_REACH, right: SHADOW_REACH, top: SHADOW_REACH, bottom: -SHADOW_REACH, near: 1, far: SUN_AWAY + 250 });
  sun.shadow.normalBias = 0.07; sun.shadow.bias = -0.00007;
  scene.add(ambient, sun, sun.target, sky);

  // 人造物：保持极简的几何体与纯色，只在小岛上
  const box = new THREE.BoxGeometry(2, 1, 2), cyl = new THREE.CylinderGeometry(1, 1, 1, 24);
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
  const up = new THREE.Vector3(0, 1, 0);
  const at = (x: number, y: number, z: number, yaw: number, sx: number, sy: number, sz: number) =>
    new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(up, yaw), new THREE.Vector3(sx, sy, sz));
  for (const s of solids) {
    if (s.glass || s.tree || s.rock || s.pass) continue; // 玻璃由关卡自己画，树和岩石见 env/plants.ts，写实的桥见 env/bridge.ts
    put(s.kind === 'box' ? box : s.kind === 'ramp' ? ramp : cyl, s.color, at(s.x, (s.y0 + s.y1) / 2, s.z, s.yaw, s.hx, s.y1 - s.y0, s.kind === 'cyl' ? s.hx : s.hz));
  }
  for (const g of groups.values()) scene.add(instances(g.geo, g.color, g.list));

  const flag = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.8, 0.04), flat('#f2c14e'));
  flag.position.set(0.75, 6.1, -18);
  flag.castShadow = true;
  scene.add(flag);

  // ---------- 环境：第一次走进去时生成，之后只切换显示 ----------
  const built = new Map<string, Backdrop>();
  let ready = false; // 着色器编译好之前什么都不画；各个环境用的着色器相同，只需要等一次
  let current: Backdrop | null = null, quality = 2;
  function enter(x: number, camera: THREE.Camera) {
    const e = environmentAt(x);
    let next = built.get(e.id);
    if (!next) { built.set(e.id, next = createBackdrop(e, renderer)); next.setQuality(quality); scene.add(next.group); if (built.size === 1) void warmUp(renderer, scene, camera, scene).then(() => { ready = true; }); }
    if (next === current) return;
    if (current) current.group.visible = false;
    current = next; next.group.visible = true;
    fog.density = FOG[e.id];
  }
  /** 0 低、1 中、2 高 */
  function setQuality(level: number) {
    quality = level;
    for (const s of built.values()) s.setQuality(level);
    loadSurfaces(renderer, level > 1);
    sun.shadow.mapSize.setScalar(SHADOW_SIZE[level]);
    sun.shadow.map?.dispose(); sun.shadow.map = null;
  }
  setQuality(quality);

  const light = new THREE.Vector3(0, 1, 0), right = new THREE.Vector3(), over = new THREE.Vector3(), focus = new THREE.Vector3(), ahead = new THREE.Vector3();
  /** 阴影范围跟随玩家，往镜头前方偏一些；按阴影贴图的像素对齐，移动时边缘才不闪。 */
  const follow = (v: { x: number; y: number; z: number }, camera: THREE.Camera) => {
    enter(v.x, camera);
    current!.follow(camera, light);
    sky.position.copy(camera.position);
    camera.getWorldDirection(ahead).setY(0).multiplyScalar(SHADOW_REACH * 0.5);
    const x = v.x + ahead.x, z = v.z + ahead.z;
    const texel = SHADOW_REACH * 2 / sun.shadow.mapSize.x;
    right.crossVectors(up, light).normalize(); over.crossVectors(light, right);
    const a = Math.round((x * right.x + z * right.z) / texel) * texel, b = Math.round((x * over.x + v.y * over.y + z * over.z) / texel) * texel;
    focus.set(0, 0, 0).addScaledVector(right, a).addScaledVector(over, b).addScaledVector(light, x * light.x + v.y * light.y + z * light.z);
    sun.target.position.copy(focus);
    sun.position.copy(focus).addScaledVector(light, SUN_AWAY);
  };

  const smooth = (a: number, b: number, v: number) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
  const tone = (zenith: string, horizon: string, sunlight: string) => ({ zenith: new THREE.Color(zenith), horizon: new THREE.Color(horizon), sun: new THREE.Color(sunlight) });
  const day = tone('#2f6cb0', '#b4cfe0', '#fff0d8'), moonlit = new THREE.Color('#5a74a8'), dusk = tone('#4d6795', '#dcae93', '#ffb884'), dark = tone('#070d1f', '#18243d', '#9dbaff');
  /** 设置时刻（0–1，0 为清晨），返回夜晚的程度（0–1）。lightless：镜头在没有光源的区域里，日月和天光都照不进来 */
  const setTime = (t: number, lightless = false) => {
    const night = smooth(NIGHT_FROM - 0.04, NIGHT_FROM + 0.03, t) * (1 - smooth(0.96, 1, t));
    const glow = Math.max(smooth(NIGHT_FROM - 0.12, NIGHT_FROM - 0.04, t) * (1 - smooth(NIGHT_FROM - 0.02, NIGHT_FROM + 0.04, t)), t < 0.06 ? 1 - t / 0.06 : 0, smooth(0.95, 1, t));
    nature.zenith.value.copy(day.zenith).lerp(dark.zenith, night).lerp(dusk.zenith, glow * 0.8);
    nature.horizon.value.copy(day.horizon).lerp(dark.horizon, night).lerp(dusk.horizon, glow * 0.8);
    sun.color.copy(day.sun).lerp(dark.sun, night).lerp(dusk.sun, glow);
    const mix = (a: number, b: number) => a + (b - a) * night;
    sun.intensity = mix(lighting.daySun, lighting.moon);
    ambient.color.copy(nature.zenith.value).lerp(nature.horizon.value, 0.8).lerp(moonlit, night);
    ambient.groundColor.set('#7d7758').lerp(moonlit, night * 0.85);
    ambient.intensity = mix(lighting.dayAmbient + lighting.duskAmbient * glow, lighting.nightAmbient);
    const dim = mix(1, lighting.nightSky); // 环境光的颜色取自天空，算完再调天空的亮度
    nature.zenith.value.multiplyScalar(dim); nature.horizon.value.multiplyScalar(dim);
    if (lightless) {
      sun.intensity = 0; ambient.intensity = lighting.darkAmbient;
      ambient.color.set('#aebfd6'); ambient.groundColor.set('#77808c');
      nature.zenith.value.multiplyScalar(0.01); nature.horizon.value.multiplyScalar(0.01);
    }
    fog.color.copy(nature.horizon.value);
    // 草木透光、云和水面不受灯光对象影响，按同样的比例变
    const usualSun = mix(SHADER_BASE.daySun, SHADER_BASE.moon), usualAmbient = mix(SHADER_BASE.dayAmbient + SHADER_BASE.duskAmbient * glow, SHADER_BASE.nightAmbient);
    nature.brightness.value = (sun.intensity + ambient.intensity) / (usualSun + usualAmbient);
    const a = (t / NIGHT_FROM) * Math.PI; // 太阳白天自东向西；夜里月亮停在高处
    if (night > 0.5) light.set(-14, 42, 20); else light.set(Math.cos(a) * 36, 10 + 30 * Math.sin(a), 18);
    light.normalize();
    nature.sunDir.value.copy(light); nature.sunColor.value.copy(sun.color).multiplyScalar((1 - 0.75 * night) * sun.intensity / usualSun);
    nature.night.value = lightless ? 1 : night; nature.time.value = performance.now() / 1000 % 3600;
    return lightless ? 1 : night;
  };
  return { scene, follow, setTime, setQuality, get ready() { return ready; } };
}

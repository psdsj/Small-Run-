// 海岸的吊桥（写实风格）：木板桥面、木护栏、吊索、桥头柱、石桥墩、灯柱、护栏外侧隔几根立柱挂一盏的马灯，桥侧还有一条小舢板和一只浮标。
// 只在海岸环境里生成。碰撞以 shared/world/coast-site.ts 的 Solid 为准（带 pass 标记，world.ts 不画），这里按同一份 COAST 数据画样子：
// 木板和扶手顶面的高度都与 coast-site.ts 用同一个 bridgeY 公式，和碰撞对齐。画面没有文字，装饰都取自真实的吊桥。
// 位置是相对海岸中心的坐标（x、z 是桥的本地坐标，group.position.x = 环境中心 e.x，由 env/index.ts 挂到环境组下）。
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { bridgeY, COAST, coastHeight } from '../../../shared/world/coast.ts';
import { place } from './scatter.ts';
import { GRASS_TINT, natural, nature, SURFACE, surfaceUniforms } from './shared.ts';
import { lighting } from '../world/lighting.ts';

const b = COAST.bridge;
/** 护栏 Solid 中线所在的 x（和 coast-site.ts 一样：half + 0.06，厚 0.12） */
const RAIL_X = b.half + 0.06;

/** 桥面在 z 处的高度：用和碰撞一样的分段直线坡（每段两端是 bridgeY），画出来的板面踩上去是平的 */
function deckTop(z: number) {
  const L = b.to - b.from, u = Math.max(0, Math.min(b.segments, (z - b.from) / L * b.segments)), i = Math.min(b.segments - 1, Math.floor(u)), f = u - i;
  return bridgeY(b.from + L * i / b.segments) * (1 - f) + bridgeY(b.from + L * (i + 1) / b.segments) * f;
}
const segZ = (i: number) => b.from + (b.to - b.from) * i / b.segments;

/** 标出这一件木料的木纹方向（0 沿 x、1 竖直、2 沿 z）和深浅倍数：每块板深浅略有不同才不像一整片 */
const grain = <T extends THREE.BufferGeometry>(g: T, axis: 0 | 1 | 2, shade = 1) => { g.userData.grain = axis; g.userData.shade = shade; return g; };

/** 合并一组几何，并给每个顶点写 tint（乘到颜色上，再乘这一件自己的深浅）和 grain（木纹方向，没标的按沿 z）。几何必须都有 position */
function merged(list: THREE.BufferGeometry[], tint: [number, number, number]) {
  const all = list.map((g) => {
    const n = g.getAttribute('position').count, c = new Float32Array(n * 3), k = (g.userData.shade as number | undefined) ?? 1;
    for (let i = 0; i < n; i++) c.set([tint[0] * k, tint[1] * k, tint[2] * k], i * 3);
    g.setAttribute('tint', new THREE.BufferAttribute(c, 3));
    g.setAttribute('grain', new THREE.BufferAttribute(new Float32Array(n).fill((g.userData.grain as number | undefined) ?? 2), 1));
    return g;
  });
  return mergeGeometries(all)!;
}

/** 沿 z 的一段斜板：顶面从 (z0, y0) 到 (z1, y1)，横向居中在 x，宽 w，厚 h（板在顶面下面） */
function slab(x: number, z0: number, z1: number, y0: number, y1: number, w: number, h: number) {
  const ang = Math.atan2(y1 - y0, z1 - z0); // 绕 X 转，让本地 +z 跟着升高
  return new THREE.BoxGeometry(w, h, Math.hypot(z1 - z0, y1 - y0)).applyMatrix4(new THREE.Matrix4().makeRotationX(-ang)).translate(x, (y0 + y1) / 2 - h / 2, (z0 + z1) / 2);
}

/** 两点之间的圆索 */
function rope(a: THREE.Vector3, c: THREE.Vector3, r: number, seg = 6) {
  const d = c.clone().sub(a);
  return new THREE.CylinderGeometry(r, r, d.length(), seg, 1).applyMatrix4(
    new THREE.Matrix4().compose(a.clone().add(c).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()), new THREE.Vector3(1, 1, 1)));
}

/** 固定的起伏：同样的 z 每次得到同样的值（0–1） */
const wobble = (v: number) => Math.abs(Math.sin(v * 12.9898 + 4.1) * 43758.5453) % 1;

// ---------- 材质 ----------
// 三个材质都带 attribute tint：合并时给每个顶点写的明暗倍数。顶点着色器的 vAt 是相对环境中心的位置（网格挂在海岸的组下，group.position.x = e.x，顶点 x 本身就是相对中心的坐标）

/** 木板和木柱：刨过的旧木料，顺着木纹的细条纹由噪声算出，不用树皮照片（照片上的裂口和斑块铺在板面上像一片污渍）。只有贴近水面的部分略暗、略光 */
function woodMaterial() {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.8 });
  natural(m, {}, [
    ['common', 'attribute vec3 tint; attribute float grain; varying vec3 vTint; varying float vGrain;'],
    ['begin_vertex', '#include <begin_vertex>\nvAt = position; vTint = tint; vGrain = grain;'],
  ], [
    ['common', 'varying vec3 vTint; varying float vGrain; float rough, cavity;'],
    ['map_fragment', `{
  float along = vGrain < 0.5 ? vAt.x : vGrain < 1.5 ? vAt.y : vAt.z;
  vec2 side = vGrain < 0.5 ? vAt.yz : vGrain < 1.5 ? vAt.xz : vAt.xy;
  float across = side.x + side.y * 1.31;
  float streak = fbm(vec2(along * 1.3, across * 46.0)), broad = vnoise(vec2(along * 0.35 + 7.0, across * 7.0));
  float keep = 1.0 - smoothstep(0.35, 1.2, fwidth(across) * 46.0); // 远处一个像素里有好几条纹，淡掉才不闪
  float g = mix(0.5, streak, keep) * 0.65 + broad * 0.35;
  float wet = smoothstep(0.7, 0.15, vAt.y);
  diffuseColor.rgb = mix(vec3(0.105, 0.066, 0.036), vec3(0.215, 0.148, 0.086), g) * vTint * (1.0 - 0.3 * wet);
  rough = mix(0.8, 0.45, wet) - 0.1 * g; cavity = openSky(vAt);
}`],
    ['roughnessmap_fragment', 'float roughnessFactor = rough;'],
    ['aomap_fragment', 'reflectedLight.indirectDiffuse *= cavity;'],
  ]);
  return m;
}

/** 铁件：吊索、铁箍、灯柱，暗蓝灰的旧铁 */
function ironMaterial() {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0.7 });
  natural(m, {}, [
    ['common', 'attribute vec3 tint; varying vec3 vTint; varying vec3 vN;'],
    ['begin_vertex', '#include <begin_vertex>\nvAt = position; vTint = tint; vN = normal;'],
  ], [
    ['common', 'varying vec3 vTint, vN; float rough, cavity;'],
    ['map_fragment', 'diffuseColor.rgb = vec3(0.055, 0.06, 0.07) * vTint; rough = 0.48 + 0.3 * vnoise(vAt.xz * 8.0 + vAt.y * 12.0); cavity = openSky(vAt) * (0.5 + 0.5 * smoothstep(-0.5, 0.5, vN.y));'],
    ['roughnessmap_fragment', 'float roughnessFactor = rough;'],
    ['aomap_fragment', 'reflectedLight.indirectDiffuse *= cavity;'],
  ]);
  return m;
}

/** 石头：石桥墩和桥头石座，和岛上的岩石同一种做法（rocks.ts） */
function stoneMaterial() {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.9 });
  natural(m, surfaceUniforms(), [
    ['common', 'attribute vec3 tint; varying vec3 vTint; varying vec3 vN;'],
    ['begin_vertex', '#include <begin_vertex>\nvAt = position; vTint = tint; vN = normal;'],
  ], [
    ['common', `varying vec3 vTint, vN; ${GRASS_TINT} ${SURFACE}\nvec3 bumped; float rough, cavity;`],
    ['map_fragment', `{
  vec3 n = normalize(vN); vec3 px = dFdx(vAt), py = dFdy(vAt);
  Surface s = cliff(ROCK, vAt, n, px, py, 0.4), g = cliff(CLIFF, vAt + 9.0, n, px, py, 0.13);
  s.color = mix(vec3(grey(s.color)), s.color, 0.6) * mix(1.0, grey(g.color) / 0.083, 0.6) * 1.35 * vTint; s.bump += g.bump * 0.7;
  float wet = smoothstep(0.45, 0.0, vAt.y + (vnoise(vAt.xz * 3.0) - 0.5) * 0.15);
  float mossy = smoothstep(0.55, 0.9, n.y + (vnoise(vAt.xz * 2.1) - 0.5) * 0.7) * smoothstep(1.4, 2.4, vAt.y) * 0.5;
  s.color = mix(s.color, grassTint(vAt.xz) * (0.45 + 0.6 * s.height), mossy);
  diffuseColor.rgb = s.color * (1.1 - 0.38 * wet); rough = mix(0.9, 0.35, wet);
  cavity = (0.5 + 0.5 * smoothstep(0.05, 0.6, s.height)) * (0.45 + 0.55 * smoothstep(-0.5, 0.5, n.y)) * openSky(vAt);
  bumped = normalize(n + s.bump);
}`],
    ['roughnessmap_fragment', 'float roughnessFactor = rough;'],
    ['normal_fragment_maps', 'normal = normalize((viewMatrix * vec4(bumped, 0.0)).xyz);'],
    ['aomap_fragment', 'reflectedLight.indirectDiffuse *= cavity;'],
  ]);
  return m;
}

// ---------- 部件 ----------

/** 桥面：一排排横放的木板（每排三块板，接缝逐排错开），顶面贴着桥面 Solid；板下两侧有纵梁 */
function deck() {
  const parts: THREE.BufferGeometry[] = [], T = 0.055, edge = b.half - 0.02, gap = 0.024, third = edge * 2 / 3;
  const n = Math.round((b.to - b.from) / 0.29), step = (b.to - b.from) / n;
  for (let r = 0; r < n; r++) {
    const z0 = b.from + r * step + gap / 2, z1 = b.from + (r + 1) * step - gap / 2, mis = (wobble(z0) - 0.5) * 0.008;
    const y0 = deckTop(z0) - 0.002 + mis, y1 = deckTop(z1) - 0.002 + mis; // 顶面略低于碰撞面
    // 两条接缝一起左右挪，三块板首尾相接、正好铺满整个宽度：既不叠在一起，也不在桥边留缺口
    const j = (wobble(z0 + 7.3) - 0.5) * third * 0.8, cuts = [-edge, -third / 2 + j, third / 2 + j, edge];
    for (let c = 0; c < 3; c++) {
      const x0 = cuts[c] + (c ? gap / 2 : 0), x1 = cuts[c + 1] - (c < 2 ? gap / 2 : 0);
      parts.push(grain(slab((x0 + x1) / 2, z0, z1, y0, y1, x1 - x0, T), 0, 0.88 + 0.24 * wobble(z0 * 3.1 + c * 1.7)));
    }
  }
  // 纵梁顶面在木板底面之下，不和木板重叠
  for (const sx of [-1, 1]) for (let i = 0; i < b.segments; i++) {
    const z0 = segZ(i), z1 = segZ(i + 1);
    parts.push(grain(slab(sx * (edge - 0.1), z0, z1, deckTop(z0) - 0.06, deckTop(z1) - 0.06, 0.16, 0.2), 2, 0.8));
  }
  return merged(parts, [0.95, 0.88, 0.8]);
}

/** 顺桥的一整根杆：截面宽 w、厚 h，顶面中线在 (x, top(z), z)。从 z0 到 z1 切成 n 小段，相邻两段共用同一圈顶点，连成一条没有接缝的弧 */
function sweep(x: number, z0: number, z1: number, top: (z: number) => number, w: number, h: number, n = 112) {
  const pos: number[] = [], nor: number[] = [], idx: number[] = [];
  const corners = [[-w / 2, 0], [w / 2, 0], [w / 2, -h], [-w / 2, -h]], out = [[0, 1], [1, 0], [0, -1], [-1, 0]];
  for (let f = 0; f < 4; f++) {
    const p = corners[f], q = corners[(f + 1) % 4], base = pos.length / 3;
    for (let i = 0; i <= n; i++) {
      const z = z0 + (z1 - z0) * i / n, y = top(z), slope = (top(z + 0.05) - top(z - 0.05)) / 0.1, k = Math.hypot(1, slope);
      pos.push(x + p[0], y + p[1], z, x + q[0], y + q[1], z);
      for (let v = 0; v < 2; v++) nor.push(out[f][0], out[f][1] / k, -out[f][1] * slope / k); // 顶面和底面的法线跟着坡度歪一点
      if (i < n) { const a = base + i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    }
  }
  for (const [z, dir] of [[z0, -1], [z1, 1]] as const) { // 两头封口
    const base = pos.length / 3, y = top(z);
    for (const c of corners) { pos.push(x + c[0], y + c[1], z); nor.push(0, 0, dir); }
    idx.push(...(dir < 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]).map((v) => base + v));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3 * 2), 2)); // 合并时各件的属性要一样
  g.setIndex(idx);
  return g;
}

/** 扶手的顶面：光滑的弧，桥面的解析高度 + rail。护栏 Solid 的顶面（coast-site.ts）是沿这条弧的 25 厘米小段，相差不到 1 厘米 */
const railTop = (z: number) => bridgeY(z) + b.rail;

/** 护栏：两端是桥头柱（和 Solid 一样 0.24 见方，顶在桥面 + post），中间 9 根方柱托着扶手；扶手和下面三道横杆各是一整根顺着桥面拱起的弧。
 * 各件的面都不落在同一个平面上：立柱顶在扶手底下，扶手和横杆两头插进桥头柱里面，横杆从立柱中间穿过 */
function rails() {
  const parts: THREE.BufferGeometry[] = [];
  const posts = 10;
  for (const sx of [-1, 1]) {
    const x = sx * RAIL_X;
    // 桥头柱：位置、大小和 coast-site.ts 的桥头柱一致（z = from - 0.06 和 to + 0.06，半宽度 0.12）
    for (const z of [b.from - 0.06, b.to + 0.06]) {
      const top = bridgeY(z) + b.post, h = b.post + 1.48;
      parts.push(grain(new THREE.BoxGeometry(0.24, h, 0.24).translate(x, top - 0.02 - h / 2, z), 1));
      parts.push(grain(new THREE.BoxGeometry(0.3, 0.05, 0.3).translate(x, top - 0.025, z), 2, 0.85)); // 柱顶压条，不高于 Solid 顶面
    }
    // 立柱：顶在扶手底面（扶手厚 0.07），下端到纵梁底，不伸进桥墩上的横梁
    for (let i = 1; i < posts; i++) {
      const z = b.from + (b.to - b.from) * i / posts, y0 = deckTop(z) - 0.27, y1 = railTop(z) - 0.06;
      parts.push(grain(new THREE.BoxGeometry(0.15, y1 - y0, 0.15).translate(x, (y0 + y1) / 2, z), 1, 0.92));
    }
    // 扶手（宽 0.1）和三道横杆。最下面一道离桥面 0.14，高过桥头石座；其余两道把到扶手的空当三等分
    parts.push(sweep(x, b.from - 0.1, b.to + 0.1, railTop, 0.1, 0.07));
    for (let k = 0; k < 3; k++) { const up = 0.2 + (b.rail - 0.2) * k / 3; parts.push(sweep(x, b.from - 0.1, b.to + 0.1, (z) => bridgeY(z) + up, 0.07, 0.06)); }
  }
  return merged(parts, [0.86, 0.8, 0.72]);
}

/** 吊索：两侧各一道顺着桥面拱起的铁索，正在护栏上方，两端穿进桥头柱（柱顶下 0.1），中间比桥面拱起 0.9 米；每根立柱处有吊杆落到顶杆上；两端从桥头柱外侧斜拉到岸上的石锚 */
function cables() {
  const parts: THREE.BufferGeometry[] = [], stone: THREE.BufferGeometry[] = [], SEG = 36, R = 0.024, ARC = 0.9;
  const cableY = (z: number) => { const t = Math.max(0, Math.min(1, (z - b.from) / (b.to - b.from))); return deckTop(z) + b.post - 0.1 + ARC * 4 * t * (1 - t); };
  for (const sx of [-1, 1]) {
    const x = sx * RAIL_X;
    let prev: THREE.Vector3 | null = null;
    for (let i = 0; i <= SEG; i++) {
      const p = new THREE.Vector3(x, cableY(b.from + (b.to - b.from) * i / SEG), b.from + (b.to - b.from) * i / SEG);
      if (prev) parts.push(rope(prev, p, R));
      prev = p;
    }
    for (let i = 1; i < 10; i++) {
      const z = b.from + (b.to - b.from) * i / 10;
      parts.push(rope(new THREE.Vector3(x, railTop(z) - 0.01, z), new THREE.Vector3(x, cableY(z), z), 0.012));
    }
    // 两头的斜拉索：落到岸上一块石锚上（石锚的位置按地形高度摆，不会悬空）
    for (const [z, dir] of [[b.from - 0.06, -1], [b.to + 0.06, 1]] as const) {
      const ax = sx * (b.half + 1.7), az = z + dir * 2.2, ay = coastHeight(ax, az) + 0.14;
      parts.push(rope(new THREE.Vector3(sx * (RAIL_X + 0.1), bridgeY(z) + b.post - 0.1, z + dir * 0.1), new THREE.Vector3(ax * 0.92, ay, az), R * 0.8));
      stone.push(new THREE.BoxGeometry(0.42, 0.5, 0.42).applyMatrix4(place(ax, ay - 0.1, az, 0.4 * sx, 1, 1, 1)));
    }
  }
  return { iron: merged(parts, [0.9, 0.92, 0.95]), stone: merged(stone, [0.9, 0.92, 0.94]) };
}

/** 石桥墩：水道里四组石柱（桥长 28 米，撑在 28% 和 72% 处），从海床一直砌到桥面下，上面压着石梁；两边石梁上横搁一根木梁托住纵梁。
 * 从上到下依次是木板、纵梁（底在桥面下 0.26）、木梁（0.28–0.54）、石梁（0.54–0.86）、石柱，一层压一层，互不穿插 */
function piers() {
  const stone: THREE.BufferGeometry[] = [], wood: THREE.BufferGeometry[] = [];
  for (const t of [0.28, 0.72]) {
    const zc = b.from + (b.to - b.from) * t, y = deckTop(zc);
    for (const sx of [-1, 1]) {
      const x = sx * (b.half + 1.0);
      for (let k = 0; k < 4; k++) {
        const w = 0.8 + wobble(k + zc) * 0.45, d = 0.8 + wobble(k * 3.1 + zc) * 0.45, h = 9 + wobble(k * 7.7 + zc) * 0.8;
        const ox = (wobble(k * 1.3 + zc) - 0.5) * 0.5, oz = (wobble(k * 2.9 + zc) - 0.5) * 0.5, yaw = wobble(k * 5.1 + zc) * 1.1;
        stone.push(new THREE.BoxGeometry(w, h, d).applyMatrix4(place(x + ox, y - 0.7 - h / 2, zc + oz, yaw, 1, 1, 1)));
      }
      stone.push(new THREE.BoxGeometry(1.25, 0.32, 1.05).applyMatrix4(place(x, y - 0.7, zc, 0.1, 1, 1, 1)));
    }
    wood.push(grain(new THREE.BoxGeometry((b.half + 1.35) * 2, 0.26, 0.3).translate(0, y - 0.41, zc), 0, 0.75));
  }
  return { stone: merged(stone, [0.92, 0.94, 0.97]), wood: merged(wood, [0.95, 0.88, 0.8]) };
}

/** 桥头石座：桥面两头落在岸上的地方，护栏外各压一块矮石墩，大小和 coast-site.ts 的 Solid 完全一样（只高出桥面 0.12，不伸进桥面和横杆） */
function abutments() {
  const parts: THREE.BufferGeometry[] = [];
  for (const [zc, top] of [[b.from - 0.1, b.fromY], [b.to + 0.1, b.toY]] as const) for (const sx of [-1, 1])
    parts.push(new THREE.BoxGeometry(0.54, 1.17, 0.95).translate(sx * (b.half + 0.28), top - 1.05 + 0.585, zc));
  return merged(parts, [0.9, 0.92, 0.94]);
}

/** 装饰一：南岸桥头两侧，西边是成盘卷起来的缆绳，东边是一只木桶，都落在小岛的台面上，离灯柱和斜拉索的石锚各一米左右 */
function props() {
  const wood: THREE.BufferGeometry[] = [], iron: THREE.BufferGeometry[] = [];
  const gx = -(b.half + 2.5), bz = b.to + 1.3, cy = coastHeight(gx, bz);
  for (let k = 0; k < 4; k++) wood.push(new THREE.TorusGeometry(0.36 - k * 0.07, 0.06, 6, 14).rotateX(Math.PI / 2).translate(gx, cy + 0.05 + k * 0.1, bz));
  const bx = b.half + 2.5, by = coastHeight(bx, bz);
  const barrel = new THREE.CylinderGeometry(0.25, 0.21, 0.64, 14, 1), bp = barrel.getAttribute('position');
  for (let i = 0; i < bp.count; i++) { const y = bp.getY(i), s = 1 + 0.09 * Math.cos(y * 8); bp.setX(i, bp.getX(i) * s); bp.setZ(i, bp.getZ(i) * s); }
  barrel.computeVertexNormals();
  wood.push(grain(barrel.translate(bx, by + 0.32, bz), 1));
  for (const y of [0.1, 0.5]) iron.push(new THREE.TorusGeometry(0.236, 0.018, 5, 18).rotateX(Math.PI / 2).translate(bx, by + y, bz));
  return { wood: merged(wood, [0.88, 0.82, 0.7]), iron: merged(iron, [0.95, 0.95, 1]) };
}

/** 装饰二：护栏外侧的马灯。两侧交错着每隔四根立柱挂一盏（全桥四盏，同侧相隔 11 米）：立柱外面伸出一根铁挑臂，灯挂在臂端。
 * 灯都在护栏外、顶杆以下，桥上走的人和站在护栏上的人都碰不到。夜里发光；点光只放两盏，各照半座桥 */
function lanterns() {
  const iron: THREE.BufferGeometry[] = [], glow: THREE.BufferGeometry[] = [], lightAt: THREE.Vector3[] = [];
  for (const [sx, i] of [[-1, 2], [1, 4], [-1, 6], [1, 8]] as const) {
    const z = b.from + (b.to - b.from) * i / 10, face = RAIL_X + 0.075, x = sx * (face + 0.3), arm = railTop(z) - 0.14, top = arm - 0.11;
    iron.push(new THREE.BoxGeometry(0.012, 0.3, 0.07).translate(sx * (face + 0.006), arm - 0.1, z)); // 钉在立柱上的铁板
    iron.push(new THREE.BoxGeometry(0.34, 0.025, 0.025).translate(sx * (face + 0.17), arm, z));
    iron.push(rope(new THREE.Vector3(sx * (face + 0.01), arm - 0.22, z), new THREE.Vector3(sx * (face + 0.26), arm - 0.01, z), 0.009, 5)); // 斜撑
    iron.push(new THREE.CylinderGeometry(0.006, 0.006, 0.05, 5).translate(x, arm - 0.035, z));
    iron.push(new THREE.TorusGeometry(0.026, 0.005, 5, 12).translate(x, arm - 0.084, z)); // 提环
    iron.push(new THREE.CylinderGeometry(0.018, 0.07, 0.05, 10).translate(x, top - 0.025, z)); // 伞形顶盖
    iron.push(new THREE.CylinderGeometry(0.05, 0.05, 0.016, 10).translate(x, top - 0.058, z));
    glow.push(new THREE.CylinderGeometry(0.042, 0.048, 0.15, 10).translate(x, top - 0.141, z)); // 玻璃罩
    for (let k = 0; k < 4; k++) { const a = Math.PI / 4 + k * Math.PI / 2; iron.push(new THREE.BoxGeometry(0.007, 0.15, 0.007).translate(x + Math.cos(a) * 0.056, top - 0.141, z + Math.sin(a) * 0.056)); } // 护丝
    iron.push(new THREE.CylinderGeometry(0.058, 0.066, 0.034, 10).translate(x, top - 0.233, z)); // 油壶
  }
  for (const i of [3, 7]) { const z = b.from + (b.to - b.from) * i / 10; lightAt.push(new THREE.Vector3(0, deckTop(z) + 1.0, z)); }
  return { iron: merged(iron, [0.9, 0.92, 0.96]), glow: mergeGeometries(glow)!, lightAt };
}

/** 装饰三：南岸桥头两侧的两根高灯柱，柱顶挑出一条横臂挂着灯箱。夜里亮起暖光（两盏点光） */
function lampPosts() {
  const parts: THREE.BufferGeometry[] = [], glass: THREE.BufferGeometry[] = [], lights: THREE.PointLight[] = [];
  for (const sx of [-1, 1]) {
    const x = sx * (b.half + 1.7), z = b.to + 0.7, base = coastHeight(x, z) - 0.03; // 灯座略埋进地面
    parts.push(new THREE.CylinderGeometry(0.06, 0.09, 3.1, 8).translate(x, base + 1.55, z));
    parts.push(new THREE.CylinderGeometry(0.15, 0.19, 0.18, 8).translate(x, base + 0.09, z));
    parts.push(new THREE.BoxGeometry(0.055, 0.055, 0.85).translate(x, base + 3.08, z - 0.38));
    parts.push(rope(new THREE.Vector3(x, base + 2.55, z), new THREE.Vector3(x, base + 3.04, z - 0.6), 0.022));
    const lz = z - 0.72, ly = base + 2.76;
    parts.push(rope(new THREE.Vector3(x, base + 3.08, lz), new THREE.Vector3(x, ly + 0.2, lz), 0.012));
    parts.push(new THREE.CylinderGeometry(0.12, 0.1, 0.05, 8).translate(x, ly + 0.21, lz));
    parts.push(new THREE.CylinderGeometry(0.1, 0.12, 0.045, 8).translate(x, ly - 0.2, lz));
    glass.push(new THREE.CylinderGeometry(0.085, 0.07, 0.34, 8).translate(x, ly, lz));
    const lamp = new THREE.PointLight('#ffdca6', 0, 16, 1.4);
    lamp.position.set(x, ly, lz);
    lights.push(lamp);
  }
  return { body: merged(parts, [0.9, 0.92, 0.96]), glass: mergeGeometries(glass)!, lights };
}

/** 装饰四：挂在桥东侧的小舢板，两条绳子吊在桥边纵梁上，船底正好擦着水面 */
function dinghy() {
  const zc = b.from + (b.to - b.from) * 0.42, cx = b.half + 1.7;
  const hull = new THREE.SphereGeometry(1, 16, 8, 0, Math.PI * 2, Math.PI * 0.45, Math.PI * 0.55), hp = hull.getAttribute('position');
  for (let i = 0; i < hp.count; i++) hp.setXYZ(i, hp.getX(i) * 0.5, hp.getY(i) * 0.5 + 0.2, hp.getZ(i) * 1.35);
  hull.computeVertexNormals();
  const wood: THREE.BufferGeometry[] = [hull.translate(cx, 0, zc)];
  wood.push(new THREE.TorusGeometry(1, 0.035, 5, 20).rotateX(Math.PI / 2).scale(0.505, 1, 1.355).translate(cx, 0.278, zc));
  for (const dz of [-0.55, 0.45]) wood.push(new THREE.BoxGeometry(0.88, 0.035, 0.2).translate(cx, 0.14, zc + dz));
  const cord: THREE.BufferGeometry[] = [], tx = b.half - 0.05, ty = deckTop(zc) - 0.1;
  for (const s of [-1, 1]) cord.push(rope(new THREE.Vector3(cx - 0.42, 0.29, zc + s * 1.25), new THREE.Vector3(tx, ty, zc + s * 0.9), 0.014, 5));
  return { wood: merged(wood, [0.9, 0.84, 0.72]), cord: merged(cord, [0.8, 0.75, 0.65]) };
}

/** 装饰五：桥西侧水面上的系船浮标，绳从浮标连到桥边纵梁 */
function buoy() {
  const zc = b.from + (b.to - b.from) * 0.6, x = -(b.half + 1.9);
  const body = new THREE.CylinderGeometry(0.3, 0.36, 0.5, 12), bp = body.getAttribute('position');
  for (let i = 0; i < bp.count; i++) { const y = bp.getY(i); if (y > 0) { const s = 1 - 0.35 * (y / 0.25) ** 2; bp.setX(i, bp.getX(i) * s); bp.setZ(i, bp.getZ(i) * s); } }
  body.computeVertexNormals();
  const parts: THREE.BufferGeometry[] = [body.translate(x, 0.08, zc), new THREE.CylinderGeometry(0.028, 0.028, 0.8, 6).translate(x, 0.6, zc), new THREE.SphereGeometry(0.055, 8, 6).translate(x, 1.0, zc)];
  const cord = [rope(new THREE.Vector3(x + 0.2, 0.3, zc), new THREE.Vector3(-(b.half - 0.05), deckTop(zc) - 0.08, zc), 0.014, 5)];
  return { wood: merged(parts, [0.95, 0.75, 0.68]), cord: merged(cord, [0.8, 0.75, 0.65]) };
}

/** 海岸的吊桥。网格直接挂在环境组下（group.position.x = e.x），顶点坐标就是相对海岸中心的坐标 */
export function createBridge() {
  const group = new THREE.Group(), wood = woodMaterial(), iron = ironMaterial(), stone = stoneMaterial();
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, cast = true) => { const m = new THREE.Mesh(geo, mat); m.castShadow = cast; m.receiveShadow = true; group.add(m); return m; };
  const pier = piers();
  const deckMesh = add(deck(), wood), railMesh = add(rails(), wood), pierMesh = add(pier.stone, stone); add(pier.wood, wood);
  const cb = cables(); const cableMesh = add(cb.iron, iron); add(cb.stone, stone);
  add(abutments(), stone);
  const pr = props(); add(pr.wood, wood); add(pr.iron, iron);
  const dg = dinghy(), by = buoy(); add(dg.wood, wood); const dgCord = add(dg.cord, wood, false); add(by.wood, wood); const byCord = add(by.cord, wood, false);
  const lt = lanterns(); add(lt.iron, iron, false);
  /** 发光的部分：白天几乎不亮，夜里由 follow 点亮（带环境反射材质的明暗跟着天色，这里只改自发光） */
  const glowMat = new THREE.MeshStandardMaterial({ color: '#ffe2ae', emissive: '#ffb45c', emissiveIntensity: 0, roughness: 0.7 });
  add(lt.glow, glowMat, false);
  const lanternLights = lt.lightAt.map((at) => { const l = new THREE.PointLight('#ffcf8f', 0, 12, 1.4); l.position.copy(at); group.add(l); return l; });
  const lp = lampPosts(); add(lp.body, iron); for (const l of lp.lights) group.add(l);
  const glassMat = new THREE.MeshStandardMaterial({ color: '#ffe6bd', emissive: '#ffc470', emissiveIntensity: 0, roughness: 0.4 });
  add(lp.glass, glassMat, false);

  return {
    group,
    /** 每帧调用，在 setTime 之后：按夜晚的程度点亮灯柱和马灯 */
    follow(_camera: THREE.Camera, _sun: THREE.Vector3) {
      const n = nature.night.value, power = lighting.roomLamp * n;
      for (const l of lp.lights) l.intensity = power * 3;
      for (const l of lanternLights) l.intensity = power * 1.6;
      glowMat.emissiveIntensity = n * 1.8; glassMat.emissiveIntensity = n * 2.2;
    },
    setQuality(level: number) {
      // 低档：铁索、小舢板和浮标的绳子、桥墩不投影；中档起桥墩也投影，高档全部投影
      cableMesh.castShadow = level > 0; dgCord.castShadow = level > 0; byCord.castShadow = level > 0; pierMesh.castShadow = level > 1; deckMesh.castShadow = level > 0; railMesh.castShadow = level > 0;
    },
  };
}
// 各种自然材质共用的参数、着色器片段和贴图。
import * as THREE from 'three';

/** 正在画某个镜面（水面、镜子）里的影像。这期间别的镜面不再画自己的，否则会一层套一层 */
export const reflection = { active: false };
/** 每帧更新一次，所有自然材质共用同一份。 */
export const nature = {
  time: { value: 0 },
  sunDir: { value: new THREE.Vector3(0, 1, 0) }, sunColor: { value: new THREE.Color() },
  zenith: { value: new THREE.Color() }, horizon: { value: new THREE.Color() },
  night: { value: 0 },
  /** 光强相对 SHADER_BASE 的倍数；水面自己算明暗，靠它跟上 */
  brightness: { value: 1 },
};

export const NOISE = /* glsl */`
float hash1(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash1(i), hash1(i + vec2(1, 0)), f.x), mix(hash1(i + vec2(0, 1)), hash1(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 3.1; a *= 0.5; } return s; }`;

/** 草的颜色：地面和草叶必须一致，否则近处的草像浮在另一种颜色上 */
export const GRASS_TINT = /* glsl */`
vec3 grassTint(vec2 p) {
  float a = vnoise(p / 31.0), b = vnoise(p / 7.0 + 9.0), c = vnoise(p / 1.9 + 4.0);
  vec3 t = mix(vec3(0.118, 0.152, 0.050), vec3(0.200, 0.212, 0.078), a * 0.7 + c * 0.3);
  return mix(t, vec3(0.30, 0.255, 0.135), smoothstep(0.55, 1.0, b * 0.55 + a * 0.4 + c * 0.2));
}`;

/** 天空的颜色：天空球、水面反射和远处的雾共用 */
export const SKY = /* glsl */`
uniform vec3 sunDir, sunColor, zenith, horizon; uniform float night, brightness, time;
vec3 sunGlow(float s) { return sunColor * (0.10 * pow(s, 5.0) + 0.18 * pow(s, 40.0)) * (1.0 - 0.8 * night); }
vec3 skyBase(vec3 d) {
  float h = max(d.y, 0.0);
  return mix(horizon, zenith, 1.0 - exp(-h * 3.2)) + sunGlow(max(dot(d, sunDir), 0.0));
}`;
export const skyUniforms = () => ({ sunDir: nature.sunDir, sunColor: nature.sunColor, zenith: nature.zenith, horizon: nature.horizon, night: nature.night, brightness: nature.brightness, time: nature.time });

/** 空气：远处的东西先发蓝，再融进地平线；朝着太阳的方向更亮。低处比高处浓。 */
export const HAZE = /* glsl */`
vec3 hazed(vec3 c, vec3 to, float y, float density) {
  float d = length(to);
  vec3 far = 1.0 - exp(-pow(d * density, 1.4) * vec3(0.8, 1.0, 1.3) * mix(0.55, 1.0, exp(-max(y, 0.0) / 160.0)));
  return mix(c, mix(zenith, horizon, 0.8) * 0.92 + sunGlow(max(dot(to / d, sunDir), 0.0)), far);
}`;

// ---------- 云：天上看到的云和落在地上的云影取自同一片 ----------
const CLOUD_SIZE = 512;
/** 首尾相接的噪声：R 云团，G 细节 */
function cloudMap() {
  const n = CLOUD_SIZE, data = new Uint8Array(n * n * 4);
  const h = (i: number, j: number, s: number) => { let k = Math.imul(i + 71 * s, 0x27d4eb2d) ^ Math.imul(j + 13 * s, 0x165667b1); k = Math.imul(k ^ (k >>> 15), 0x2c1b3c6d); return ((k ^ (k >>> 13)) >>> 0) / 4294967296; };
  const at = (x: number, y: number, f: number) => { // f 是整张图上的格数，取模后就首尾相接
    const u = x / n * f, v = y / n * f, i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, p = a * a * (3 - 2 * a), q = b * b * (3 - 2 * b), i1 = (i + 1) % f, j1 = (j + 1) % f;
    return (h(i, j, f) * (1 - p) + h(i1, j, f) * p) * (1 - q) + (h(i, j1, f) * (1 - p) + h(i1, j1, f) * p) * q;
  };
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    let big = 0, fine = 0;
    for (const [f, w] of [[5, 0.42], [10, 0.28], [20, 0.16], [40, 0.09], [80, 0.05]]) big += w * at(x, y, f);
    for (const [f, w] of [[8, 0.35], [16, 0.3], [32, 0.2], [64, 0.15]]) fine += w * (1 - Math.abs(2 * at(x, y, f) - 1)); // 翻卷的边缘
    data.set([big * 255, fine * 255, 0, 255], (y * n + x) * 4);
  }
  const t = new THREE.DataTexture(data, n, n);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  return t;
}
export const clouds = { value: cloudMap() };
export const CLOUDS = /* glsl */`
uniform sampler2D clouds;
const float CLOUD_BASE = 620.0;
/* 单位是米；大于 0 的地方有云 */
float cloudAt(vec2 p) { p += time * vec2(7.0, 3.0); return textureLod(clouds, p / 7400.0, 0.0).r * 0.8 + textureLod(clouds, p / 2300.0 + 0.3, 0.0).g * 0.2 - 0.628; }`;

// ---------- 阳光：近处用阴影贴图，更远处查地形阴影（见 shade.ts） ----------
export const shade = { shadeNear: { value: null as THREE.Texture | null }, shadeFar: { value: null as THREE.Texture | null }, openness: { value: null as THREE.Texture | null }, shadeArea: { value: new THREE.Vector2(1, 1) } };
const SUNLIGHT = /* glsl */`
uniform sampler2D shadeNear, shadeFar, openness; uniform vec2 shadeArea;
float sunShadow = 1.0;
float underCeiling(sampler2D m, vec2 uv, float y) { vec2 c = texture2D(m, uv).rg; float soft = 0.35 + c.g * 0.02; return smoothstep(-soft, soft, y + 0.3 - c.r); }
/* sharp：阴影贴图的结果；at：在阴影贴图里的位置 */
float sunThrough(float sharp, vec3 at, vec3 p) {
  vec2 e = abs(at.xy * 2.0 - 1.0); float beyond = smoothstep(0.78, 0.96, max(e.x, e.y));
  if (beyond > 0.0) {
    float far = underCeiling(shadeFar, p.xz / shadeArea.y + 0.5, p.y);
#ifndef CROWN
    vec2 uv = p.xz / shadeArea.x + 0.5; // 树冠自己就在树影图里，不能再查
    if (max(abs(uv.x - 0.5), abs(uv.y - 0.5)) < 0.495) far *= underCeiling(shadeNear, uv, p.y);
#endif
    sharp = mix(sharp, far, beyond);
  }
  float cover = cloudAt(p.xz + sunDir.xz / max(sunDir.y, 0.2) * (CLOUD_BASE - p.y));
  return sharp * (1.0 - 0.6 * smoothstep(0.0, 0.08, cover) * (1.0 - night));
}
/* 能看到多少天空：谷底和崖脚暗一些 */
float openSky(vec3 p) { return mix(0.5, 1.0, texture2D(openness, p.xz / shadeArea.y + 0.5).r); }`;
const LIGHTS = THREE.ShaderChunk.lights_fragment_begin.replace(/directLight\.color \*= [^;]*?(getShadow\( directionalShadowMap[^;]*?vDirectionalShadowCoord\[ i \] \)) : 1\.0;/,
  (_, call) => `sunShadow = sunThrough(${call}, vDirectionalShadowCoord[ i ].xyz / vDirectionalShadowCoord[ i ].w, vAt); directLight.color *= sunShadow;`);

// ---------- 照片材质（Poly Haven，CC0），每种占数组贴图的一层；顺序与 SURFACE 里的编号一致 ----------
const files = import.meta.glob<string>('../../assets/*.{webp,jpg}', { eager: true, query: '?url', import: 'default' });
const asset = (name: string) => files[`../../assets/${name}`];
const LAYERS = ['grass', 'forest', 'rock', 'cliff', 'scree', 'pebbles', 'snow', 'sand', 'bark'];

function layered(size: number, srgb: boolean, data: Uint8Array | null) {
  const t = new THREE.DataArrayTexture(data, size, size, LAYERS.length);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
/** 照片加载完之前先用各自的平均颜色，顺序同 LAYERS */
const MEANS = [111, 109, 66, 113, 90, 47, 113, 104, 94, 92, 82, 59, 92, 79, 60, 111, 102, 92, 124, 124, 126, 126, 111, 89, 90, 78, 66];
const blank = (srgb: boolean) => { const t = layered(1, srgb, new Uint8Array(4 * LAYERS.length).map((_, i) => (srgb && i % 4 < 3 ? MEANS[(i >> 2) * 3 + i % 4] : 128))); t.needsUpdate = true; return t; };
/** albedo 颜色；detail 的 RG 为法线，B 为高度 */
const surfaces = { albedoMap: { value: blank(true) }, detailMap: { value: blank(false) } };

const blobs = new Map<string, Promise<Blob>>();
/** 在后台线程解码、缩放，不卡住画面 */
async function picture(name: string, size?: number) {
  let file = blobs.get(name);
  if (!file) blobs.set(name, file = fetch(asset(name)).then((r) => r.blob()));
  return createImageBitmap(await file, { premultiplyAlpha: 'none', colorSpaceConversion: 'none', ...(size && { resizeWidth: size, resizeHeight: size, resizeQuality: 'high' as const }) });
}
export const nextFrame = () => new Promise<void>((ok) => { setTimeout(ok, 30); }); // 切到后台时 requestAnimationFrame 不会触发
let loaded = 0;
/** 每次只传一层，分摊到许多帧里 */
async function upload(renderer: THREE.WebGLRenderer, slot: { value: THREE.DataArrayTexture }, names: string[], size: number, srgb: boolean, current: () => boolean) {
  const t = layered(size, srgb, null);
  t.generateMipmaps = true; t.needsUpdate = true;
  renderer.initTexture(t);
  for (const [i, name] of names.entries()) {
    const image = await picture(name, size), one = new THREE.Texture(image);
    if (!current()) { image.close(); t.dispose(); return; } // 等待时又换了档
    one.flipY = false; one.colorSpace = t.colorSpace;
    t.generateMipmaps = i === names.length - 1;
    renderer.copyTextureToTexture(one, t, null, new THREE.Vector3(0, 0, i));
    one.dispose(); image.close();
    await nextFrame();
  }
  slot.value.dispose(); slot.value = t;
}
/** 地表照片。sharp：用 2048 的颜色贴图，否则 1024 */
export function loadSurfaces(renderer: THREE.WebGLRenderer, sharp: boolean) {
  const size = sharp ? 2048 : 1024;
  if (size === loaded) return;
  if (!loaded) void upload(renderer, surfaces.detailMap, LAYERS.map((n) => `${n}-detail.jpg`), 1024, false, () => true);
  loaded = size;
  void upload(renderer, surfaces.albedoMap, LAYERS.map((n) => `${n}.webp`), size, true, () => size === loaded);
}

/** 枝叶等带透明的贴图 */
export function cutout(name: string) {
  const t = new THREE.Texture();
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.flipY = false;
  return { map: t, ready: picture(`${name}.webp`).then((image) => { t.image = image; t.needsUpdate = true; }) };
}

const offscreen = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
/** 在后台编译着色器。直接画的话，第一帧要停住好几秒等它们编译完 */
export function warmUp(renderer: THREE.WebGLRenderer, object: THREE.Object3D, camera: THREE.Camera, scene: THREE.Scene) {
  const before = renderer.getRenderTarget();
  renderer.setRenderTarget(offscreen); // 画到屏幕和画到贴图用的着色器不同，场景都是画到贴图
  const done = renderer.compileAsync(object, camera, scene);
  renderer.setRenderTarget(before);
  return done;
}

/** 地面与岩石共用的贴图采样。法线直接在世界坐标里扰动，不需要切线。 */
export const SURFACE = /* glsl */`
uniform sampler2DArray albedoMap, detailMap;
const float GRASS = 0.0, FOREST = 1.0, ROCK = 2.0, CLIFF = 3.0, SCREE = 4.0, PEBBLES = 5.0, SNOW = 6.0, SAND = 7.0, BARK = 8.0;
struct Surface { vec3 color; vec3 bump; float height; };
Surface planar(float layer, vec2 uv, vec2 dx, vec2 dy) {
  vec3 d = textureGrad(detailMap, vec3(uv, layer), dx, dy).rgb;
  vec2 n = (d.rg - 0.5) * 2.0;
  return Surface(textureGrad(albedoMap, vec3(uv, layer), dx, dy).rgb, vec3(n.x, 0.0, -n.y), d.b);
}
/* 每隔几米换一个偏移，看不出同一张照片在重复；两种偏移之间按高度衔接 */
Surface varied(float layer, vec2 p, float scale, vec2 dx, vec2 dy) {
  vec2 uv = p * scale; dx *= scale; dy *= scale;
  float k = vnoise(uv * 0.55 + layer * 7.0) * 8.0, i = floor(k), f = k - i;
  Surface a = planar(layer, uv + sin(vec2(3.0, 7.0) * i), dx, dy), b = planar(layer, uv + sin(vec2(3.0, 7.0) * (i + 1.0)), dx, dy);
  f = smoothstep(0.25, 0.75, f + (b.height - a.height) * 0.3);
  return Surface(mix(a.color, b.color, f), mix(a.bump, b.bump, f), mix(a.height, b.height, f));
}
/* 从两个侧面和顶面投影，陡崖上不拉伸 */
Surface cliff(float layer, vec3 p, vec3 n, vec3 px, vec3 py, float scale) {
  vec3 w = pow(abs(n), vec3(6.0)); w /= w.x + w.y + w.z; w = max(w - 0.03, 0.0); w /= w.x + w.y + w.z;
  Surface s = Surface(vec3(0), vec3(0), 0.0), t;
  p *= scale; px *= scale; py *= scale;
  if (w.x > 0.0) { t = planar(layer, vec2(p.z, -p.y), vec2(px.z, -px.y), vec2(py.z, -py.y)); s.color += t.color * w.x; s.bump += vec3(0, -t.bump.z, t.bump.x) * w.x; s.height += t.height * w.x; }
  if (w.z > 0.0) { t = planar(layer, vec2(p.x, -p.y), vec2(px.x, -px.y), vec2(py.x, -py.y)); s.color += t.color * w.z; s.bump += vec3(t.bump.x, -t.bump.z, 0) * w.z; s.height += t.height * w.z; }
  if (w.y > 0.0) { t = planar(layer, p.xz, px.xz, py.xz); s.color += t.color * w.y; s.bump += t.bump * w.y; s.height += t.height * w.y; }
  return s;
}
float grey(vec3 c) { return dot(c, vec3(0.3, 0.55, 0.15)); }`;
export const surfaceUniforms = () => surfaces;

/** 给内置材质加上自定义片段：[在哪个 #include 处, 换成什么] */
export function patch(material: THREE.Material, uniforms: Record<string, { value: unknown }>, vertex: [string, string][], fragment: [string, string][]) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    const apply = (source: string, edits: [string, string][]) => edits.reduce((s, [name, code]) => s.replace(`#include <${name}>`, () => code), source);
    shader.vertexShader = apply(shader.vertexShader, vertex);
    shader.fragmentShader = apply(shader.fragmentShader, fragment);
  };
  const key = JSON.stringify([vertex, fragment]);
  material.customProgramCacheKey = () => key;
}
/**
 * 自然景物的材质：在 patch 的基础上加上地形阴影、云影和空气。
 * 顶点着色器必须给 vAt（相对环境中心的位置）赋值。片段里可以直接用 NOISE、SKY 的内容，以及 sunShadow（光照算完之后）。
 */
export function natural(material: THREE.Material, uniforms: Record<string, { value: unknown }>, vertex: [string, string][], fragment: [string, string][], crown = false) {
  const own = new Map(vertex), pixel = new Map(fragment);
  own.set('common', `#include <common>\nvarying vec3 vAt;\n${own.get('common') ?? ''}`);
  pixel.set('common', `#include <common>\n${crown ? '#define CROWN\n' : ''}varying vec3 vAt;\n${NOISE}${SKY}${HAZE}${CLOUDS}${SUNLIGHT}\n${pixel.get('common') ?? ''}`);
  pixel.set('lights_fragment_begin', LIGHTS);
  pixel.set('fog_fragment', '#ifdef USE_FOG\ngl_FragColor.rgb = hazed(gl_FragColor.rgb, (vec4(-vViewPosition, 0.0) * viewMatrix).xyz, vAt.y, fogDensity);\n#endif');
  patch(material, { ...skyUniforms(), ...shade, clouds, ...uniforms }, [...own], [...pixel]);
}

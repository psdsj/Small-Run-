// 各种自然材质共用的参数、着色器片段和贴图。
import * as THREE from 'three';

/** 每帧更新一次，所有自然材质共用同一份。 */
export const nature = {
  time: { value: 0 },
  sunDir: { value: new THREE.Vector3(0, 1, 0) }, sunColor: { value: new THREE.Color() },
  zenith: { value: new THREE.Color() }, horizon: { value: new THREE.Color() },
  night: { value: 0 },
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
  float a = vnoise(p / 31.0), b = vnoise(p / 7.0 + 9.0);
  vec3 c = mix(vec3(0.075, 0.115, 0.032), vec3(0.15, 0.17, 0.058), a);
  return mix(c, vec3(0.24, 0.205, 0.10), smoothstep(0.55, 0.95, b * 0.6 + a * 0.5));
}`;

/** 天空的颜色：天空球和水面反射共用 */
export const SKY = /* glsl */`
uniform vec3 sunDir, sunColor, zenith, horizon; uniform float night, time;
vec3 skyBase(vec3 d) {
  float h = max(d.y, 0.0), s = max(dot(d, sunDir), 0.0);
  vec3 c = mix(horizon, zenith, 1.0 - exp(-h * 3.6));
  return c + sunColor * (0.10 * pow(s, 6.0) + 0.16 * pow(s, 60.0)) * (1.0 - 0.8 * night);
}`;
export const skyUniforms = () => ({ sunDir: nature.sunDir, sunColor: nature.sunColor, zenith: nature.zenith, horizon: nature.horizon, night: nature.night, time: nature.time });

// ---------- 照片材质（Poly Haven，CC0），每种占数组贴图的一层 ----------
const files = {
  grass: [new URL('../../assets/grass.jpg', import.meta.url).href, new URL('../../assets/grass-detail.jpg', import.meta.url).href],
  forest: [new URL('../../assets/forest.jpg', import.meta.url).href, new URL('../../assets/forest-detail.jpg', import.meta.url).href],
  rock: [new URL('../../assets/rock.jpg', import.meta.url).href, new URL('../../assets/rock-detail.jpg', import.meta.url).href],
  pebbles: [new URL('../../assets/pebbles.jpg', import.meta.url).href, new URL('../../assets/pebbles-detail.jpg', import.meta.url).href],
  snow: [new URL('../../assets/snow.jpg', import.meta.url).href, new URL('../../assets/snow-detail.jpg', import.meta.url).href],
  sand: [new URL('../../assets/sand.jpg', import.meta.url).href, new URL('../../assets/sand-detail.jpg', import.meta.url).href],
};
const LAYERS = Object.values(files);

function layered(size: number, srgb: boolean) {
  const t = new THREE.DataArrayTexture(new Uint8Array(size * size * 4 * LAYERS.length).fill(128), size, size, LAYERS.length);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true; t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
/** 颜色 */
export const albedo = layered(1024, true);
/** RG 为法线，B 为高度 */
export const detail = layered(512, false);
export const foliage = new THREE.Texture();
foliage.colorSpace = THREE.SRGBColorSpace; foliage.anisotropy = 4;
foliage.flipY = false;

const image = async (url: string) => { const i = new Image(); i.src = url; await i.decode(); return i; };
async function fill(t: THREE.DataArrayTexture, urls: string[]) {
  const size = t.image.width, c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true })!;
  c.width = c.height = size;
  const images = await Promise.all(urls.map(image));
  images.forEach((im, i) => {
    g.drawImage(im, 0, 0, size, size);
    (t.image.data as Uint8Array).set(g.getImageData(0, 0, size, size).data, i * size * size * 4);
  });
  t.needsUpdate = true;
}
/** 贴图就绪后完成；之前地面显示为素色。 */
export const texturesReady = Promise.all([
  fill(albedo, LAYERS.map((f) => f[0])), fill(detail, LAYERS.map((f) => f[1])),
  image(new URL('../../assets/foliage.webp', import.meta.url).href).then((im) => { foliage.image = im; foliage.needsUpdate = true; }),
]);

/** 地面与岩石共用的贴图采样。法线直接在世界坐标里扰动，不需要切线。 */
export const SURFACE = /* glsl */`
uniform sampler2DArray albedoMap, detailMap;
const float GRASS = 0.0, FOREST = 1.0, ROCK = 2.0, PEBBLES = 3.0, SNOW = 4.0, SAND = 5.0;
struct Surface { vec3 color; vec3 bump; float height; };
Surface planar(float layer, vec2 uv, vec2 dx, vec2 dy) {
  vec3 d = textureGrad(detailMap, vec3(uv, layer), dx, dy).rgb;
  vec2 n = (d.rg - 0.5) * 2.0;
  return Surface(textureGrad(albedoMap, vec3(uv, layer), dx, dy).rgb, vec3(n.x, 0.0, -n.y), d.b);
}
/** 岩石：从两个侧面和顶面投影，陡崖上不拉伸 */
Surface cliff(vec3 p, vec3 n, vec3 px, vec3 py, float scale) {
  vec3 w = pow(abs(n), vec3(5.0)); w /= w.x + w.y + w.z;
  Surface s = Surface(vec3(0), vec3(0), 0.0);
  p *= scale; px *= scale; py *= scale;
  vec3 c, d; vec2 b;
  c = textureGrad(albedoMap, vec3(p.z, -p.y, ROCK), vec2(px.z, -px.y), vec2(py.z, -py.y)).rgb; d = textureGrad(detailMap, vec3(p.z, -p.y, ROCK), vec2(px.z, -px.y), vec2(py.z, -py.y)).rgb; b = d.rg * 2.0 - 1.0;
  s.color += c * w.x; s.bump += vec3(0, b.y, b.x) * w.x; s.height += d.b * w.x;
  c = textureGrad(albedoMap, vec3(p.x, -p.y, ROCK), vec2(px.x, -px.y), vec2(py.x, -py.y)).rgb; d = textureGrad(detailMap, vec3(p.x, -p.y, ROCK), vec2(px.x, -px.y), vec2(py.x, -py.y)).rgb; b = d.rg * 2.0 - 1.0;
  s.color += c * w.z; s.bump += vec3(b.x, b.y, 0) * w.z; s.height += d.b * w.z;
  c = textureGrad(albedoMap, vec3(p.xz, ROCK), px.xz, py.xz).rgb; d = textureGrad(detailMap, vec3(p.xz, ROCK), px.xz, py.xz).rgb; b = d.rg * 2.0 - 1.0;
  s.color += c * w.y; s.bump += vec3(b.x, 0, -b.y) * w.y; s.height += d.b * w.y;
  // 照片偏棕，压成冷一些的灰岩，保留明暗
  s.color = mix(vec3(dot(s.color, vec3(0.35, 0.5, 0.15))), s.color, 0.35) * vec3(1.12, 1.12, 1.14);
  return s;
}`;
export const surfaceUniforms = () => ({ albedoMap: { value: albedo }, detailMap: { value: detail } });
/** 给内置材质加上自定义片段：[在哪个 #include 处, 换成什么] */
export function patch(material: THREE.Material, uniforms: Record<string, { value: unknown }>, vertex: [string, string][], fragment: [string, string][]) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    const apply = (source: string, edits: [string, string][]) => edits.reduce((s, [name, code]) => s.replace(`#include <${name}>`, code), source);
    shader.vertexShader = apply(shader.vertexShader, vertex);
    shader.fragmentShader = apply(shader.fragmentShader, fragment);
  };
  const key = JSON.stringify([vertex, fragment]);
  material.customProgramCacheKey = () => key;
}

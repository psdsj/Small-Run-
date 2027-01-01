import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { WATER, type Environment, type WildId } from '../../../shared/world/terrain.ts';
import type { Ground } from './ground.ts';
import { HAZE, NOISE, reflection, shade, SKY, skyUniforms } from './shared.ts';

const vertexShader = /* glsl */`
uniform mat4 textureMatrix; varying vec4 vMirror; varying vec3 vWorld; varying vec2 vLocal;
#include <common>
#include <logdepthbuf_pars_vertex>
void main() {
  vec4 at = vec4(position, 1.0);
  vMirror = textureMatrix * at; vWorld = (modelMatrix * at).xyz;
  vLocal = vec2(position.x, -position.y); // 平面绕 X 转了 -90°
  gl_Position = projectionMatrix * modelViewMatrix * at;
}`;
const fragmentShader = /* glsl */`
uniform sampler2D tDiffuse; uniform vec3 color; // Reflector 固定要有这两个
uniform highp sampler2D heights; uniform vec4 area; // 格数、格长、半边长、是否有远景
uniform float mirror, stream, wave, fogDensity; uniform vec3 deep, shallow;
varying vec4 vMirror; varying vec3 vWorld; varying vec2 vLocal;
uniform sampler2D shadeFar; uniform vec2 shadeArea;
${SKY} ${HAZE} ${NOISE}
float bed(vec2 p) {
  vec2 g = clamp((p + area.z) / area.y, vec2(0), vec2(area.x - 1.01)); ivec2 i = ivec2(floor(g)); vec2 f = fract(g);
  float a = texelFetch(heights, i, 0).r, b = texelFetch(heights, i + ivec2(1, 0), 0).r, c = texelFetch(heights, i + ivec2(0, 1), 0).r, d = texelFetch(heights, i + ivec2(1, 1), 0).r;
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
vec2 ripple(vec2 p) { float e = 0.12, h = vnoise(p); return vec2(vnoise(p + vec2(e, 0)) - h, vnoise(p + vec2(0, e)) - h) / e; }
void main() {
  vec2 p = vLocal; vec3 look = vWorld - cameraPosition; float dist = length(look); look /= dist;
  bool inside = max(abs(p.x), abs(p.y)) < area.z - 1.0;
  float depth = inside ? -bed(p) : area.w > 0.5 ? 1.4 : 5.0;
  vec2 flow = vec2(0.0, stream) * time;
  float calm = 1.0 / (1.0 + dist * 0.02);
  float quick = stream > 0.0 ? smoothstep(1.3, 0.3, depth) : 0.0; // 浅滩水急
  vec2 n = ripple(p * 0.35 + flow * 0.35 + time * 0.12) * 0.9 + ripple(p * 1.3 + flow * 1.3 - time * vec2(0.35, 0.22)) * 0.6 + ripple(p * vec2(4.6, 2.6) + flow * 3.4 + time * 0.5) * (0.25 + 0.5 * quick);
  n *= wave * (0.35 + 0.65 * calm);
  vec3 up = normalize(vec3(-n.x, 1.0, -n.y));
  float fresnel = 0.02 + 0.98 * pow(1.0 - max(dot(-look, up), 0.0), 5.0);
  fresnel = min(fresnel, 0.85);
  vec3 r = reflect(look, up); r.y = abs(r.y);
  vec3 seen = skyBase(r);
  if (mirror > 0.5) { vec2 uv = vMirror.xy / vMirror.w + n * vec2(0.12, 0.2) * calm; seen = texture2D(tDiffuse, clamp(uv, 0.002, 0.998)).rgb; }
  vec2 roof = texture2D(shadeFar, p / shadeArea.y + 0.5).rg; float sunny = smoothstep(-1.0, 1.0, 0.5 - roof.x); // 在不在山影里
  float light = brightness * mix(1.0, 0.10, night) * (0.3 + 0.7 * smoothstep(-0.05, 0.4, sunDir.y) * mix(0.3, 1.0, sunny));
  float murk = 1.0 - exp(-max(depth, 0.0) * 1.15);
  vec3 body = mix(shallow, deep, smoothstep(0.2, 3.0, depth)) * light;
  vec3 c = mix(body, seen, fresnel);
  c += sunColor * pow(max(dot(reflect(look, up), sunDir), 0.0), 420.0) * 6.0 * sunny * (1.0 - 0.7 * night);
  // 岸边与浅滩上的白沫
  float lace = vnoise(p * vec2(3.2, 1.7) + flow * 1.7 + n) * vnoise(p * 7.0 + flow * 4.0);
  float foam = smoothstep(0.24, 0.02, depth + (lace - 0.25) * 0.35) * 0.5 + quick * smoothstep(0.42, 0.62, lace) * 0.75;
  if (stream == 0.0) foam *= 0.5 + 0.5 * sin(time * 0.8 + depth * 14.0);
  c = mix(c, vec3(0.85, 0.9, 0.92) * light, clamp(foam, 0.0, 1.0) * calm);
  float alpha = clamp(max(murk * 0.94, max(fresnel, foam * calm)), 0.0, 1.0) * smoothstep(-0.02, 0.05, depth);
  gl_FragColor = vec4(hazed(c, look * dist, 0.0, fogDensity), max(alpha, smoothstep(300.0, 900.0, dist)));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export interface Water { mesh: THREE.Mesh; setMirror: (on: boolean) => void }

/** 水面。hidden：不必出现在倒影里的东西 */
export function createWater(e: Environment & { id: WildId }, ground: Ground, fogDensity: number, hidden: () => THREE.Object3D[]): Water {
  const { grid } = e, size = ground.far ? ground.far.half * 2 : 5000;
  const shader = {
    name: 'NatureWater', vertexShader, fragmentShader,
    uniforms: { tDiffuse: { value: null }, color: { value: null }, textureMatrix: { value: null }, heights: { value: null }, area: { value: null }, mirror: { value: 1 }, stream: { value: 0 }, wave: { value: 1 }, fogDensity: { value: 0 }, deep: { value: null }, shallow: { value: null } },
  };
  const mesh = new Reflector(new THREE.PlaneGeometry(size, size), { shader, textureWidth: 896, textureHeight: 504, clipBias: 0.003, multisample: 0 });
  const material = mesh.material as THREE.ShaderMaterial, u = material.uniforms;
  Object.assign(u, skyUniforms(), { shadeFar: shade.shadeFar, shadeArea: shade.shadeArea });
  u.heights.value = ground.heights;
  u.area.value = new THREE.Vector4(grid.n, grid.cell, grid.half, ground.far ? 1 : 0);
  u.stream.value = e.id === 'valley' ? -0.9 : 0; u.wave.value = { island: 0.3, mountain: 0.09, valley: 0.2, coast: 0.55 }[e.id];
  u.fogDensity.value = fogDensity;
  u.deep.value = new THREE.Color({ island: '#0f4a5c', mountain: '#123f45', valley: '#1b3a33', coast: '#0c4262' }[e.id]);
  u.shallow.value = new THREE.Color({ island: '#3f8f92', mountain: '#456f6a', valley: '#5f7358', coast: '#3aa6a8' }[e.id]);
  material.transparent = true; material.depthWrite = false;
  mesh.rotation.x = -Math.PI / 2; mesh.position.y = WATER;
  const reflect = mesh.onBeforeRender;
  mesh.onBeforeRender = (...args) => {
    if (!u.mirror.value || reflection.active) return; // 镜子里的水面沿用上一次的倒影，不再套一层
    reflection.active = true;
    const off = hidden().filter((o) => o.visible);
    for (const o of off) o.visible = false;
    reflect.apply(mesh, args);
    for (const o of off) o.visible = true;
    reflection.active = false;
  };
  return { mesh, setMirror: (on) => { u.mirror.value = on ? 1 : 0; } };
}

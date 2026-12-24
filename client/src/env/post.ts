// 画面的最后几步：接触处的暗影、透过树梢和山脊的光、柔光和色调。
import * as THREE from 'three';
import { nature } from './shared.ts';

const vertexShader = 'varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const make = (uniforms: Record<string, { value: unknown }>, fragmentShader: string) => new THREE.ShaderMaterial({ uniforms, vertexShader, fragmentShader: `varying vec2 vUv;\n${fragmentShader}`, depthTest: false, depthWrite: false });
const target = (type: THREE.TextureDataType = THREE.HalfFloatType, format: THREE.PixelFormat = THREE.RGBAFormat) => new THREE.WebGLRenderTarget(1, 1, { type, format, depthBuffer: false });
const GLOWS = 5;

export function createPost(renderer: THREE.WebGLRenderer) {
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)), stage = new THREE.Scene().add(quad), flat = new THREE.Camera();
  quad.frustumCulled = false;
  renderer.info.autoReset = false; // 一帧要画好几遍，统计合在一起
  const draw = (material: THREE.Material, to: THREE.WebGLRenderTarget | null) => { quad.material = material; renderer.setRenderTarget(to); renderer.render(stage, flat); };

  let full: THREE.WebGLRenderTarget | null = null, level = 2;
  const ao = [target(THREE.UnsignedByteType, THREE.RedFormat), target(THREE.UnsignedByteType, THREE.RedFormat)], rays = target();
  const down = Array.from({ length: GLOWS }, () => target()), up = Array.from({ length: GLOWS - 1 }, () => target());
  const texel = () => ({ value: new THREE.Vector2() }), map = () => ({ value: null as THREE.Texture | null });

  const DEPTH = 'uniform sampler2D depthMap; uniform vec2 clip; float away(vec2 uv) { float z = textureLod(depthMap, uv, 0.0).r * 2.0 - 1.0; return 2.0 * clip.x * clip.y / (clip.y + clip.x - z * (clip.y - clip.x)); }';
  const clip = { value: new THREE.Vector2() }, lens = { value: new THREE.Vector2() }, depthMap = map();
  // 周围有东西挡着的地方，天光进不来
  const occlude = make({ depthMap, clip, lens, px: texel() }, `${DEPTH} uniform vec2 lens, px;
vec3 at(vec2 uv) { float d = away(uv); return vec3((uv * 2.0 - 1.0) * lens * d, -d); }
void main() {
  vec3 p = at(vUv); float d = -p.z;
  if (d > 90.0) { gl_FragColor = vec4(1); return; }
  vec3 r = at(vUv + vec2(px.x, 0)) - p, l = p - at(vUv - vec2(px.x, 0)), u = at(vUv + vec2(0, px.y)) - p, b = p - at(vUv - vec2(0, px.y));
  vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(b.z) ? u : b));
  float turn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.283, sum = 0.0;
  float reach = 0.35 + d * 0.035; vec2 span = min(reach / (d * lens), vec2(0.16));
  for (int i = 0; i < 12; i++) {
    float k = (float(i) + 0.5) / 12.0, a = float(i) * 2.4 + turn;
    vec3 v = at(vUv + vec2(cos(a), sin(a)) * span * k) - p; float m = length(v);
    sum += max(dot(v / m, n) - 0.12, 0.0) * smoothstep(reach * 1.6, reach * 0.4, m);
  }
  gl_FragColor = vec4(mix(clamp(1.0 - sum / 12.0 * 2.3, 0.0, 1.0), 1.0, smoothstep(45.0, 90.0, d)));
}`);
  const soften = make({ source: map(), depthMap, clip, px: texel() }, `${DEPTH} uniform sampler2D source; uniform vec2 px;
void main() {
  float d = away(vUv), sum = 0.0, all = 0.0;
  for (int j = -2; j <= 1; j++) for (int i = -2; i <= 1; i++) { vec2 uv = vUv + (vec2(i, j) + 0.5) * px; float w = 1.0 / (0.02 + abs(away(uv) - d) / d); sum += texture2D(source, uv).r * w; all += w; }
  gl_FragColor = vec4(sum / all);
}`);
  // 从太阳向外拖出的光：只取天空里太阳附近的亮处
  const streak = make({ source: map(), depthMap, sun: { value: new THREE.Vector3() }, aspect: { value: 1 } }, `uniform sampler2D source, depthMap; uniform vec3 sun; uniform float aspect;
void main() {
  vec2 step_ = (sun.xy - vUv) / 32.0; float noise = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))); float sum = 0.0, w = 1.0;
  vec2 uv = vUv + step_ * noise;
  for (int i = 0; i < 32; i++) { vec2 q = uv - sun.xy; q.x *= aspect; if (all(lessThan(abs(uv - 0.5), vec2(0.5)))) sum += w * step(0.99999, textureLod(depthMap, uv, 0.0).r) * exp(-dot(q, q) * 9.0); w *= 0.965; uv += step_; }
  gl_FragColor = vec4(vec3(sum / 32.0 * sun.z), 1.0);
}`);
  const shrink = make({ source: map(), px: texel(), first: { value: 0 } }, `uniform sampler2D source; uniform vec2 px; uniform float first;
vec3 pick(vec2 o) { vec3 c = min(texture2D(source, vUv + o * px).rgb, vec3(40.0)); return first > 0.5 ? c / (1.0 + max(c.r, max(c.g, c.b)) * 0.3) : c; }
void main() { gl_FragColor = vec4((pick(vec2(-1, -1)) + pick(vec2(1, -1)) + pick(vec2(-1, 1)) + pick(vec2(1, 1))) * 0.2 + pick(vec2(0)) * 0.2, 1.0); }`);
  const grow = make({ source: map(), under: map(), px: texel() }, `uniform sampler2D source, under; uniform vec2 px;
void main() {
  vec3 c = texture2D(source, vUv).rgb * 0.25;
  for (int i = 0; i < 4; i++) { float a = float(i) * 1.5708; c += texture2D(source, vUv + vec2(cos(a), sin(a)) * px).rgb * 0.125 + texture2D(source, vUv + vec2(cos(a + 0.785), sin(a + 0.785)) * px * 1.414).rgb * 0.0625; }
  gl_FragColor = vec4(mix(texture2D(under, vUv).rgb, c, 0.62), 1.0);
}`);
  const finish = make({ source: map(), aoMap: map(), glow: map(), rayMap: map(), sunColor: nature.sunColor, night: nature.night, soft: { value: new THREE.Vector3() } }, `
uniform sampler2D source, aoMap, glow, rayMap; uniform vec3 sunColor, soft; uniform float night;
#include <common>
void main() {
  vec3 c = max(texture2D(source, vUv).rgb, 0.0);
  if (soft.x > 0.0) { float l = dot(c, vec3(0.3, 0.6, 0.1)); c *= mix(1.0, texture2D(aoMap, vUv).r, soft.x * mix(1.0, 0.45, smoothstep(0.1, 0.7, l))); } // 太阳直射的地方受影响小
  if (soft.y > 0.0) c = mix(c, texture2D(glow, vUv).rgb, soft.y);
  if (soft.z > 0.0) c += sunColor * texture2D(rayMap, vUv).rgb * soft.z;
  // 暗部偏冷、亮部偏暖，略微加强对比
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c *= mix(vec3(0.95, 1.0, 1.07), vec3(1.025, 1.0, 0.965), smoothstep(0.02, 0.5, l));
  c = mix(vec3(l), c, 1.06);
  vec2 v = vUv - 0.5; c *= 1.0 - 0.32 * dot(v, v);
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor.rgb += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0; // 天空渐变不出现色阶
}`);

  const size = new THREE.Vector2(), sun = new THREE.Vector3(), facing = new THREE.Vector3();
  function fit() {
    renderer.getDrawingBufferSize(size);
    const samples = [2, 2, 4][level];
    if (full && full.width === size.x && full.height === size.y && full.samples === samples) return;
    full?.depthTexture?.dispose(); full?.dispose();
    full = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples, depthTexture: new THREE.DepthTexture(size.x, size.y) });
    const part = (t: THREE.WebGLRenderTarget, k: number) => t.setSize(Math.max(1, Math.round(size.x / k)), Math.max(1, Math.round(size.y / k)));
    ao.forEach((t) => part(t, 2)); part(rays, 4);
    down.forEach((t, i) => part(t, 2 ** (i + 1))); up.forEach((t, i) => part(t, 2 ** (i + 1)));
  }
  const px = (m: THREE.ShaderMaterial, t: { width: number; height: number }) => (m.uniforms.px.value as THREE.Vector2).set(1 / t.width, 1 / t.height);

  function render(scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    fit();
    renderer.info.reset();
    const image = full!;
    renderer.setRenderTarget(image); renderer.clear(); renderer.render(scene, camera);
    depthMap.value = image.depthTexture; clip.value.set(camera.near, camera.far);
    lens.value.set(Math.tan(camera.fov * Math.PI / 360) * camera.aspect, Math.tan(camera.fov * Math.PI / 360));
    const { uniforms: f } = finish, soft = f.soft.value as THREE.Vector3;
    soft.set(0, 0, 0); f.source.value = image.texture;
    if (level > 0) {
      px(occlude, ao[0]); draw(occlude, ao[0]);
      px(soften, ao[0]); soften.uniforms.source.value = ao[0].texture; draw(soften, ao[1]);
      f.aoMap.value = ao[1].texture; soft.x = 1;

      let from: THREE.WebGLRenderTarget = image;
      shrink.uniforms.first.value = 1;
      for (const t of down) { shrink.uniforms.source.value = from.texture; px(shrink, from); draw(shrink, t); from = t; shrink.uniforms.first.value = 0; }
      for (let i = GLOWS - 2; i >= 0; i--) { grow.uniforms.source.value = from.texture; grow.uniforms.under.value = down[i].texture; px(grow, from); draw(grow, up[i]); from = up[i]; }
      f.glow.value = from.texture; soft.y = 0.07;

      camera.getWorldDirection(facing);
      const ahead = facing.dot(nature.sunDir.value) * (1 - nature.night.value);
      if (ahead > 0.25) {
        sun.copy(camera.position).addScaledVector(nature.sunDir.value, 1000).project(camera);
        streak.uniforms.sun.value.set(sun.x / 2 + 0.5, sun.y / 2 + 0.5, 1); streak.uniforms.aspect.value = camera.aspect;
        draw(streak, rays);
        f.rayMap.value = rays.texture; soft.z = 0.32 * Math.min(1, (ahead - 0.25) * 2.5);
      }
    }
    draw(finish, null);
  }
  /** 0 低、1 中、2 高。低档只做色调 */
  return { render, setQuality: (q: number) => { level = q; } };
}

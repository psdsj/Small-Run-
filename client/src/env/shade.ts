// 阴影贴图只够照顾镜头周围几十米。更远处的山影和树影在这里按地形高度算：
// 每个位置沿着太阳的方向看过去，记下"要高过多少才晒得到太阳"。
import * as THREE from 'three';
import type { Environment, Grid } from '../../../shared/world/terrain.ts';
import { solids } from '../../../shared/world/map.ts';
import { shade } from './shared.ts';

const FAR = 512, NEAR = 1024;

/** 高度贴图用半精度：只用来投影，不需要精确 */
function texture(size: number, at: (i: number, j: number) => number) {
  const data = new Uint16Array(size * size);
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) data[j * size + i] = THREE.DataUtils.toHalfFloat(at(i, j));
  const t = new THREE.DataTexture(data, size, size, THREE.RedFormat, THREE.HalfFloatType);
  t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
  return t;
}
/** 地形加上树冠。树当作锥体 */
function canopy(e: Environment) {
  const { grid } = e, size = 640, cell = grid.half * 2 / size, tops = new Float32Array(size * size);
  for (const s of solids) {
    if (!s.tree || Math.abs(s.x - e.x) > grid.half) continue;
    const top = e.id === 'island' ? s.y0 + (s.y1 - s.y0) * 1.9 : s.y1, h = top - s.y0, r = h * (s.tree === 'fir' ? 0.24 : 0.36), cx = (s.x - e.x + grid.half) / cell, cz = (s.z + grid.half) / cell, k = r / cell;
    for (let j = Math.max(0, Math.floor(cz - k)); j < Math.min(size, cz + k); j++) for (let i = Math.max(0, Math.floor(cx - k)); i < Math.min(size, cx + k); i++) {
      const d = Math.hypot(i + 0.5 - cx, j + 0.5 - cz) / k;
      if (d < 1) tops[j * size + i] = Math.max(tops[j * size + i], top - h * (s.tree === 'fir' ? d * 0.8 : d * d * 0.6));
    }
  }
  return texture(size, (i, j) => Math.max(tops[j * size + i], grid.at((i + 0.5) * cell - grid.half, (j + 0.5) * cell - grid.half)));
}

const pass = new THREE.ShaderMaterial({
  uniforms: { field: { value: null }, size: { value: 1 }, sun: { value: new THREE.Vector3() }, reach: { value: 1 }, sky: { value: false } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }',
  fragmentShader: `varying vec2 vUv; uniform sampler2D field; uniform float size, reach; uniform vec3 sun; uniform bool sky;
void main() {
  if (sky) { // 八个方向的仰角，换算成看得到多少天空
    float h = texture2D(field, vUv).r, open = 0.0;
    for (int a = 0; a < 8; a++) {
      vec2 d = vec2(cos(float(a) * 0.785), sin(float(a) * 0.785)); float rise = 0.0;
      for (int i = 1; i <= 14; i++) { float t = 5.0 + float(i * i) * 2.4; vec2 uv = vUv + d * t / size; if (abs(uv.x - 0.5) < 0.5 && abs(uv.y - 0.5) < 0.5) rise = max(rise, (textureLod(field, uv, 0.0).r - h) / t); }
      open += 1.0 / (1.0 + rise * rise);
    }
    gl_FragColor = vec4(open / 8.0, 0.0, 0.0, 1.0); return;
  }
  vec2 d = sun.xz / size; float drop = sun.y; // 每前进 1 米（沿光线），光线升高 drop
  float top = -1000.0, from = 0.0;
  for (int i = 1; i <= 110; i++) {
    float f = float(i) / 110.0, t = reach * (f * 0.25 + f * f * 0.75);
    vec2 uv = vUv + d * t;
    if (abs(uv.x - 0.5) > 0.5 || abs(uv.y - 0.5) > 0.5) break;
    float h = textureLod(field, uv, 0.0).r - drop * t;
    if (h > top) { top = h; from = t; }
  }
  gl_FragColor = vec4(top, from, 0.0, 1.0);
}`,
  depthTest: false, depthWrite: false,
});
const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), pass), scene = new THREE.Scene().add(quad), camera = new THREE.Camera();
quad.frustumCulled = false;
const target = (size: number) => new THREE.WebGLRenderTarget(size, size, { type: THREE.HalfFloatType, format: THREE.RGFormat, depthBuffer: false });

export class Shade {
  private near = target(NEAR); private far = target(FAR); private open = target(FAR);
  private nearField: THREE.Texture; private farField: THREE.Texture;
  private sizes: [number, number];
  private at = new THREE.Vector3(); private renderer: THREE.WebGLRenderer;

  constructor(e: Environment, far: Grid | null, renderer: THREE.WebGLRenderer) {
    this.renderer = renderer;
    const { grid } = e, half = far ? far.half : grid.half, cell = half * 2 / FAR;
    this.sizes = [grid.half * 2, half * 2];
    this.nearField = canopy(e);
    this.farField = texture(FAR, (i, j) => { const x = (i + 0.5) * cell - half, z = (j + 0.5) * cell - half; return Math.max(Math.abs(x), Math.abs(z)) < grid.half ? grid.at(x, z) : far!.at(x, z); });
    this.draw(this.open, this.farField, this.sizes[1], 1, true);
  }
  private draw(to: THREE.WebGLRenderTarget, field: THREE.Texture, size: number, reach: number, sky = false) {
    const u = pass.uniforms, before = this.renderer.getRenderTarget();
    u.field.value = field; u.size.value = size; u.reach.value = reach; u.sky.value = sky; u.sun.value.copy(this.at);
    this.renderer.setRenderTarget(to); this.renderer.render(scene, camera); this.renderer.setRenderTarget(before);
  }
  /** 太阳走得很慢，转过一点点才重算 */
  update(sun: THREE.Vector3) {
    shade.shadeNear.value = this.near.texture; shade.shadeFar.value = this.far.texture; shade.openness.value = this.open.texture; shade.shadeArea.value.set(...this.sizes);
    if (this.at.distanceToSquared(sun) < 4e-6) return;
    this.at.copy(sun);
    this.draw(this.near, this.nearField, this.sizes[0], 70);
    this.draw(this.far, this.farField, this.sizes[1], Math.min(this.sizes[1], 1100));
  }
}

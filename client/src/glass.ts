// 画第一关的玻璃：雾、水珠和笔迹。数据来自服务器，见 shared/glass.ts。
import * as THREE from 'three';
import { FILM_H, FILM_W, glassHit, INK_H, INK_W, Pane, unpackFilm, unpackInk } from '../../shared/glass.ts';
import { FOG_SIDE } from '../../shared/glass-config.ts';
import { tuning } from './tuning.ts';
import { GLASS } from '../../shared/level.ts';
import type { ServerMsg } from '../../shared/protocol.ts';

const vertexShader = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
const fragmentShader = `
uniform sampler2D film, ink; uniform vec2 size; uniform float light, opacity; varying vec2 vUv;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
/* 每格一颗随机大小的水珠 */
float beads(vec2 p, float grow) {
  vec2 i = floor(p), c = vec2(hash(i), hash(i + 7.3)) * 0.5 + 0.25;
  float r = (0.12 + 0.3 * hash(i + 3.1)) * grow;
  return smoothstep(r, r * 0.55, distance(fract(p), c));
}
void main() {
  vec2 p = vUv * size;
  float water = texture2D(film, vUv).r, trace = texture2D(ink, vUv).r;
  // 薄处先成片出现，边缘不齐；细小水珠很快就把光散射开，之后变化放缓
  float patchy = water * (0.55 + 0.9 * noise(p * 7.0) * noise(p * 2.3 + 4.0) + 0.25 * noise(p * 60.0));
  float haze = 1.0 - exp(-3.2 * patchy);
  float near = 1.0 - smoothstep(0.0, 0.012, fwidth(p.x) + fwidth(p.y)); // 远处看不清颗粒，避免闪烁
  float bead = beads(p * 95.0, smoothstep(0.35, 1.0, water)) * near;
  float rim = smoothstep(0.02, 0.35, trace) * (1.0 - smoothstep(0.35, 0.9, trace)); // 被手指推到笔画边上的水
  float fog = haze * (1.0 - trace);
  vec3 color = mix(vec3(0.80, 0.87, 0.90), vec3(0.90, 0.95, 0.97), noise(p * 3.0)) + bead * 0.08 + rim * 0.1;
  float alpha = max(fog * (1.0 - bead * 0.1), rim * haze) * opacity;
  gl_FragColor = vec4(mix(vec3(0.75, 0.9, 0.95), color, step(0.001, alpha)) * light, max(alpha, 0.07));
  #include <colorspace_fragment>
}`;

export class Glass {
  private pane = new Pane(tuning);
  private goal = new Float32Array(FILM_W * FILM_H); // 服务器最近一次的雾；画面平滑地追上它
  private film: THREE.DataTexture; private ink: THREE.DataTexture;
  private material: THREE.ShaderMaterial;

  constructor(scene: THREE.Scene) {
    const texture = (w: number, h: number) => {
      const t = new THREE.DataTexture(new Uint8Array(w * h), w, h, THREE.RedFormat);
      t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
      return t;
    };
    this.film = texture(FILM_W, FILM_H); this.ink = texture(INK_W, INK_H);
    this.ink.image.data = this.pane.ink;
    this.material = new THREE.ShaderMaterial({
      vertexShader, fragmentShader, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      uniforms: { film: { value: this.film }, ink: { value: this.ink }, size: { value: new THREE.Vector2(GLASS.w, GLASS.h) }, light: { value: 1 }, opacity: { value: 1 } },
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(GLASS.w, GLASS.h), this.material);
    mesh.rotation.y = -Math.PI / 2; // 贴图的 u 沿 +Z
    mesh.position.set(0, GLASS.y + GLASS.h / 2, GLASS.z);
    scene.add(mesh);
  }

  receive(msg: Extract<ServerMsg, { t: 'pane' | 'film' | 'ink' }>) {
    if (msg.t === 'film') { unpackFilm(msg.film, this.goal); this.pane.ready = msg.ready; this.pane.hot = msg.hot; this.pane.cold = msg.cold; this.pane.hold = msg.hold; return; }
    if (msg.t === 'pane') unpackInk(msg.ink, this.pane.ink); else for (const s of msg.s) this.pane.apply(s);
    this.ink.needsUpdate = true;
  }

  update(dt: number, night: number) {
    const { film } = this.pane, out = this.film.image.data as Uint8Array, k = 1 - Math.exp(-10 * dt);
    for (let i = 0; i < film.length; i++) out[i] = 255 * (film[i] += (this.goal[i] - film[i]) * k);
    this.film.needsUpdate = true;
    this.material.uniforms.light.value = 1 - 0.35 * night;
    this.material.uniforms.opacity.value = tuning.fogOpacity;
  }

  /** 起雾的进度，0–1 */
  get amount() { return this.goal.reduce((a, b) => a + b) / this.goal.length; }

  /** 调参面板顶部的实时状态 */
  get status() {
    const { hot, cold, hold, ready } = this.pane, amount = this.amount;
    const stage = hot && cold ? (amount > 0.999 ? '已凝满' : '起雾中') : !amount ? '无雾' : hold ? `停留中，还剩 ${hold} 秒` : '消散中';
    return `热水壶${hot ? '已就位' : '未靠近'} · 冰块${cold ? '已就位' : '未靠近'}\n雾 ${Math.round(amount * 100)}% · ${stage} · ${ready ? '可写' : '不可写'}`;
  }

  /** 拿着相应道具或空手对着玻璃时的提示 */
  hint(kind: string | null, eye: { x: number; y: number; z: number }, yaw: number, pitch: number) {
    const { ready, hot, cold } = this.pane;
    if (kind === 'kettle' || kind === 'ice') {
      const [mine, other] = kind === 'kettle' ? [hot, cold] : [cold, hot];
      if (ready) return kind === 'kettle' ? '玻璃上可以写字了' : '雾已结好，对面可以写字了';
      if (!mine) return kind === 'kettle' ? '靠近玻璃，让它这一侧又热又湿' : '靠近玻璃，让它这一侧变冷';
      if (!other) return kind === 'kettle' ? '玻璃另一侧还不够冷' : '玻璃另一侧还不够热';
      return `正在起雾 ${Math.floor(this.amount * 100)}%`;
    }
    const hit = glassHit(eye, yaw, pitch, tuning.touchReach);
    if (!kind && eye.x * FOG_SIDE < 0 && ready && glassHit({ ...eye, x: -eye.x }, -yaw, pitch, tuning.touchReach)) return '雾结在对面那一侧，这边写不了';
    if (kind === 'cloth') return hit ? '按住左键擦玻璃' : '';
    if (kind || !hit) return '';
    return this.pane.canWrite(hit.u, hit.v) ? '按住左键写画' : this.amount > 0.02 ? '雾还太薄，写不上去' : '';
  }
}

// A 房的题目屏幕：抽题时像老虎机的滚轮，图案从上往下飞快滑过，再从左到右一块块刹停在题目上。
// 滑过的图案只是热闹；真正的题目等到该刹停时才由服务器发来。
import * as THREE from 'three';
import { SCREENS, SCREEN_SIZE } from '../../../../shared/levels/fog-glass/layout.ts';
import { SYMBOLS } from '../../../../shared/levels/fog-glass/symbols.ts';
import { DEV_TOOLS } from '../../../../shared/flags.ts';
import { SOUND_RATE } from '../../net/voice.ts';
import type { SoundList } from '../../sound-preview.ts';
import { tag } from '../../world/volumes.ts';
import type { LevelContext } from '../level.ts';
import { symbolStrip } from './symbol-art.ts';

const PAPER = '#1b242c', N = SYMBOLS.length;
const SPEEDS = [16, 14.8, 17, 15.4, 16.5], SPEED_UP = 40; // 每秒滑过几个图案，各块略有不同，免得看上去是一整片在动；起步的加速度
const GAP = 0.28, BRAKE = 3.5;     // 相邻两块刹停的间隔（秒）；刹停前至少再滑过几个图案。全部停稳的用时不能超过 STOP_SECONDS
const LAND = 2, SWING = 26;        // 到位时还剩的速度，变成冲过头再弹回的一下；回弹的快慢
const EXPOSURE = 0.016;            // 拖影的长度：这么多秒内滑过的距离
const RUSTLE = 0.075;              // 隔多久响一声（秒）

/** 翻一页纸的声音：气流的沙沙声渐强，末尾纸边啪地弹一下 */
function pageSound(seconds: number, snap: number) {
  const n = Math.round(seconds * SOUND_RATE), out = new Float32Array(n);
  let low = 0, slow = 0, grain = 1, peak = 0;
  for (let i = 0; i < n; i++) {
    const t = i / n, white = Math.random() * 2 - 1;
    low += (white - low) * (0.25 + 0.45 * t); slow += (low - slow) * 0.09; // 两个低通相减：只留中高频，越翻越亮
    if (i % 90 === 0) grain = 0.45 + Math.random() * 0.55;                  // 纸张抖动，响度不匀
    const swish = Math.sin(Math.PI * Math.min(1, t / 0.75)) ** 2 * 0.5, hit = t > 0.55 ? Math.exp(-(t - 0.55) * seconds * 160) * snap : 0;
    out[i] = (low - slow) * (swish * grain + hit) * Math.min(1, (1 - t) * 12);
    peak = Math.max(peak, Math.abs(out[i]));
  }
  return out.map((v) => v / peak);
}

/** 一块屏幕。at：滚到哪了，以图案为单位，增大时画面往下滑；整数时正好对齐一个图案 */
interface Reel {
  color: THREE.Color; at: { value: number }; smear: { value: number }; lit: { value: number };
  state: 'off' | 'spin' | 'brake' | 'still';
  speed: number;
  goal: number; distance: number; // 停在哪；刹车一共滑多远
  age: number;                    // 刹车或停下多久了
  flash: number;                  // 停下时亮一下
}

export class ScreenReels {
  private sound: LevelContext['sound'];
  private reels: Reel[];
  private rustles = Array.from({ length: 6 }, () => tag(pageSound(0.1, 0.9), 'reel', 0.4)); private settle = tag(pageSound(0.24, 1.6), 'reel');
  private question: number[] | null = null;
  private stopping = 0; // 收到题目多久了
  private quiet = 0;    // 离下一声还有多久

  constructor(scene: THREE.Scene, sound: LevelContext['sound']) {
    this.sound = sound;
    const size = SCREEN_SIZE - 0.04, plane = new THREE.PlaneGeometry(size, size), map = symbolStrip('#ffffff', PAPER), paper = { value: new THREE.Color(PAPER) };
    this.reels = SCREENS.map(({ x, y, z }) => {
      const material = new THREE.MeshBasicMaterial({ map }), at = { value: 0 }, smear = { value: 0 }, lit = { value: 0 };
      // 所有屏幕共用一条长图，各取一格；滑动时沿竖直方向多取几次平均成拖影，否则一帧跨过小半格，看上去是在乱跳
      material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, { at, smear, lit, paper });
        shader.fragmentShader = 'uniform float at, smear, lit; uniform vec3 paper;\n' + shader.fragmentShader.replace('#include <map_fragment>', `
          vec3 ink = vec3(0.0);
          for (int i = 0; i < 8; i++) ink += texture2D(map, vec2(vMapUv.x, (vMapUv.y + at + smear * (float(i) / 7.0 - 0.5)) / ${N}.0)).rgb / 8.0;
          diffuseColor.rgb *= mix(paper, ink, lit);`);
      };
      const face = new THREE.Mesh(plane, material);
      face.position.set(x - 0.002, y, z); face.rotation.y = -Math.PI / 2; // 朝向 A 房；平面是单面的，从背后看不见
      scene.add(face);
      return { color: material.color, at, smear, lit, state: 'off', speed: 0, goal: 0, distance: 0, age: 0, flash: 0 };
    });
  }

  /** 给音效预览面板列出来 */
  get sounds(): SoundList {
    return DEV_TOOLS ? { 抽题翻页: () => this.rustles[Math.floor(Math.random() * this.rustles.length)], 屏幕停下: () => this.settle } : {};
  }

  /** drawing：正在抽题。这时 question 先是 null，该刹停了才有 */
  receive(drawing: boolean, question: number[] | null) {
    if (!drawing && !question) { // 门开了
      for (const r of this.reels) { r.state = 'off'; r.speed = 0; }
      this.question = null;
      return;
    }
    if (drawing && this.reels.every((r) => r.state === 'off')) {
      for (const r of this.reels) { r.state = 'spin'; r.at.value = Math.random() * N; }
      this.quiet = 0;
    }
    if (!question || question.join() === this.question?.join()) return;
    this.question = question; this.stopping = 0;
    this.reels.forEach((r, i) => {
      r.goal = N - 1 - question[i]; // 长图从上往下排，at 从下往上数
      if (r.state !== 'spin') { r.state = 'still'; r.at.value = r.goal; r.age = Infinity; } // 抽完才进来，直接显示
    });
  }

  private advance(r: Reel, i: number, dt: number) {
    if (r.state === 'spin') {
      r.speed = Math.min(SPEEDS[i], r.speed + SPEED_UP * dt);
      r.at.value = (r.at.value + r.speed * dt) % N;
      if (!this.question || this.stopping < i * GAP) return;
      // 换到离终点正好几格的地方再刹车。只跳整数格：滑得正快，看不出中间换了图案，而每块都能准时停下
      const whole = -r.at.value - BRAKE;
      r.distance = BRAKE + whole - Math.floor(whole);
      r.state = 'brake'; r.speed = SPEEDS[i]; r.age = 0;
    } else r.age += dt;
    if (r.state === 'brake') {
      const time = 2 * r.distance / (SPEEDS[i] + LAND), t = Math.min(r.age, time); // 匀减速到 LAND
      r.speed = SPEEDS[i] + (LAND - SPEEDS[i]) * t / time;
      r.at.value = r.goal - r.distance + (SPEEDS[i] + r.speed) / 2 * t;
      if (r.age < time) return;
      r.state = 'still'; r.age -= time; r.speed = 0; r.flash = 1;
      this.sound(this.settle, SCREENS[i], 0.6);
    }
    if (r.state === 'still') r.at.value = r.goal + (r.age < 1 ? LAND / SWING * Math.exp(-14 * r.age) * Math.sin(SWING * r.age) : 0);
  }

  update(dt: number, tint: string) {
    this.stopping += dt;
    this.reels.forEach((r, i) => {
      this.advance(r, i, dt);
      r.smear.value = r.speed * EXPOSURE;
      r.lit.value += ((r.state === 'off' ? 0 : 1) - r.lit.value) * (1 - Math.exp(-20 * dt));
      r.flash *= Math.exp(-5 * dt);
      r.color.set(tint).multiplyScalar(1 + r.flash);
    });
    const moving = this.reels.filter((r) => r.speed > 0).length;
    this.quiet -= dt;
    if (moving && this.quiet <= 0) { // 停下的越多，声音越轻
      this.quiet = RUSTLE;
      this.sound(this.rustles[Math.floor(Math.random() * this.rustles.length)], SCREENS[2], (0.35 + Math.random() * 0.15) * (0.3 + 0.7 * moving / SCREENS.length));
    }
  }
}

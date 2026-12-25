// A 房的题目屏幕：抽题时像翻日历一样连续快速翻页，最后定格在题目上，每翻一页响一声。
// 翻过的图案由各人的客户端随机挑，只是热闹；真正的题目等抽完才由服务器发来。
import * as THREE from 'three';
import { SCREENS, SCREEN_SIZE } from '../../../../shared/levels/fog-glass/layout.ts';
import { DRAW_SECONDS } from '../../../../shared/levels/fog-glass/puzzle.ts';
import { SOUND_RATE } from '../../net/voice.ts';
import type { LevelContext } from '../level.ts';

const FAST = 0.075, SLOW = 0.24, BRAKE = 1; // 翻一页的用时（秒）；最后 BRAKE 秒从快渐渐变慢
const LAST = 0.3;                          // 定格的那一页翻得最慢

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

export class ScreenFlip {
  private faces: THREE.Texture[]; private blank: THREE.Texture;
  private sound: LevelContext['sound'];
  private screens: THREE.MeshBasicMaterial[];
  /** 正在翻走的那一页：上边固定，下边掀起来 */
  private pages: { hinge: THREE.Group; front: THREE.MeshBasicMaterial }[];
  private back = new THREE.MeshBasicMaterial({ color: '#46525c' });
  private rustles = Array.from({ length: 6 }, () => pageSound(0.1, 0.9)); private settle = pageSound(0.24, 1.6);
  private current: number[] | null = null;
  private drawing = false;
  private age = 0;             // 抽了多久
  private turn = 1; private period = FAST; // 当前这页翻到哪了，0–1
  private flash = 0;           // 定格时亮一下

  constructor(scene: THREE.Scene, sound: LevelContext['sound'], faces: THREE.Texture[], blank: THREE.Texture) {
    this.sound = sound; this.faces = faces; this.blank = blank;
    const size = SCREEN_SIZE - 0.04, plane = new THREE.PlaneGeometry(size, size), sheet = plane.clone().translate(0, -size / 2, 0), under = plane.clone().rotateY(Math.PI).translate(0, -size / 2, 0);
    this.screens = []; this.pages = [];
    for (const { x, y, z } of SCREENS) {
      const material = new THREE.MeshBasicMaterial({ map: blank }), face = new THREE.Mesh(plane, material);
      face.position.set(x - 0.002, y, z); face.rotation.y = -Math.PI / 2; // 朝向 A 房；平面是单面的，从背后看不见
      const front = new THREE.MeshBasicMaterial({ map: blank }), hinge = new THREE.Group();
      hinge.add(new THREE.Mesh(sheet, front), new THREE.Mesh(under, this.back));
      hinge.position.set(x - 0.006, y + size / 2, z); hinge.rotation.order = 'YXZ'; hinge.rotation.y = -Math.PI / 2; hinge.visible = false;
      scene.add(face, hinge);
      this.screens.push(material); this.pages.push({ hinge, front });
    }
  }

  receive(drawing: boolean, question: number[] | null) {
    if (drawing && !this.drawing) { this.age = 0; this.turn = 1; }
    if (this.drawing && question) { this.flip(question, LAST, this.settle, 0.7); this.flash = 1; }
    else if (!drawing && question?.join() !== this.current?.join()) { this.show(question); this.turn = 1; } // 抽题之后才进来，或者门开了
    this.drawing = drawing;
  }

  private show(symbols: number[] | null) {
    this.current = symbols;
    this.screens.forEach((m, i) => { m.map = symbols ? this.faces[symbols[i]] : this.blank; });
  }

  private flip(next: number[], period: number, sound: Float32Array<ArrayBuffer>, volume: number) {
    this.pages.forEach(({ front }, i) => { front.map = this.screens[i].map; });
    this.show(next);
    this.turn = 0; this.period = period;
    this.sound(sound, SCREENS[2], volume);
  }

  /** 随便 5 个：互不相同，每块屏幕也都和上一页不同，才看得出在翻 */
  private random() {
    for (;;) {
      const pool = this.faces.map((_, i) => i), next = SCREENS.map(() => pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
      if (next.every((s, i) => s !== this.current?.[i])) return next;
    }
  }

  update(dt: number, tint: string) {
    this.turn = Math.min(1, this.turn + dt / this.period);
    if (this.drawing) {
      this.age += dt;
      if (this.turn === 1 && this.age < DRAW_SECONDS - 0.1) { // 快到时间就停下等题目，免得刚起翻又被定格的那页打断
        const brake = Math.max(0, Math.min(1, (this.age - DRAW_SECONDS + BRAKE) / BRAKE));
        this.flip(this.random(), FAST + (SLOW - FAST) * brake, this.rustles[Math.floor(Math.random() * this.rustles.length)], 0.35 + Math.random() * 0.15);
      }
    }
    this.flash *= Math.exp(-5 * dt);
    for (const m of this.screens) m.color.set(tint).multiplyScalar(1 + this.flash);
    for (const { hinge, front } of this.pages) {
      hinge.visible = this.turn < 1;
      hinge.rotation.x = -Math.PI / 2 * this.turn ** 1.5; // 先慢后快地掀起来
      front.color.set(tint).multiplyScalar(1 - 0.5 * this.turn);
    }
  }
}

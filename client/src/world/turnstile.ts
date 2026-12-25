// 转门。平时静止，服务器通知有人穿过时快速转几圈再停下；位置来自各关卡的 layout.ts，规则见 server/room.ts 的 passTurnstile。
import * as THREE from 'three';
import type { Turnstile } from '../../../shared/levels/level.ts';
import { turnstiles } from '../../../shared/world/map.ts';

const WINGS = 4, STEP = Math.PI * 2 / WINGS, radius = (t: Turnstile) => t.hx - 0.07;
const SPIN_TIME = 1.2, SPIN_STEPS = 6; // 转 6 格 = 一圈半

/** 门楣上的"不能带东西"标志 */
function sign() {
  const c = document.createElement('canvas'), g = c.getContext('2d')!;
  c.width = c.height = 128;
  g.fillStyle = '#f4efe6'; g.beginPath(); g.arc(64, 64, 62, 0, 7); g.fill();
  g.fillStyle = '#26303a'; g.beginPath(); g.arc(64, 50, 19, 0, 7); g.fill();       // 球
  g.lineCap = 'round'; g.lineWidth = 11; g.strokeStyle = '#26303a';
  g.beginPath(); g.arc(64, 52, 34, 0.25 * Math.PI, 0.75 * Math.PI); g.stroke();    // 托着球的手
  g.strokeStyle = '#d63a2a'; g.beginPath(); g.arc(64, 64, 54, 0, 7); g.moveTo(26, 26); g.lineTo(102, 102); g.stroke();
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshBasicMaterial({ map, transparent: true });
}

export class Turnstiles {
  private rotors: { root: THREE.Group; from: number; to: number; time: number }[];

  constructor(scene: THREE.Scene) {
    const badge = sign();
    this.rotors = turnstiles.map((at) => {
      const { x, z, y: ground, accent } = at, R = radius(at), LOW = ground + 0.12, HIGH = at.top - 0.02, root = new THREE.Group();
      const frame = new THREE.MeshLambertMaterial({ color: accent }), pane = new THREE.MeshLambertMaterial({ color: '#dcecf2', transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false });
      const bar = (w: number, h: number, along: number, y: number, wing: THREE.Object3D) => {
        const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.05), frame);
        m.position.set(along, y, 0); m.castShadow = true;
        wing.add(m);
      };
      for (let i = 0; i < WINGS; i++) {
        const wing = new THREE.Group(), glass = new THREE.Mesh(new THREE.PlaneGeometry(R, HIGH - LOW), pane);
        wing.rotation.y = i * STEP;
        glass.position.set(R / 2, (LOW + HIGH) / 2, 0);
        wing.add(glass);
        bar(R, 0.14, R / 2, LOW + 0.07, wing); bar(R, 0.08, R / 2, HIGH - 0.04, wing); bar(R, 0.06, R / 2, ground + 1.05, wing);
        bar(0.05, HIGH - LOW, R - 0.025, (LOW + HIGH) / 2, wing);
        root.add(wing);
      }
      root.position.set(x, 0, z);
      root.rotation.y = STEP / 2;
      const plate = new THREE.Mesh(new THREE.CircleGeometry(0.27, 32), badge);
      plate.position.set(x, at.top + 0.4, z - at.hz + 0.02); plate.rotation.y = Math.PI;
      scene.add(root, plate);
      return { root, from: STEP / 2, to: STEP / 2, time: SPIN_TIME };
    });
  }

  /** 还在转时又有人穿过：从当前角度接着转 */
  spin(door: number) {
    const r = this.rotors[door];
    if (!r) return;
    r.from = r.root.rotation.y; r.time = 0;
    r.to = (Math.ceil(r.from / STEP - 0.5) + 0.5 + SPIN_STEPS) * STEP; // 总是停在门翼斜着的位置，正好封住门洞
  }

  update(dt: number) {
    for (const r of this.rotors) {
      if (r.time >= SPIN_TIME) continue;
      r.time = Math.min(SPIN_TIME, r.time + dt);
      r.root.rotation.y = r.from + (r.to - r.from) * (1 - (1 - r.time / SPIN_TIME) ** 3); // 一开始最快，逐渐停下
    }
  }
}

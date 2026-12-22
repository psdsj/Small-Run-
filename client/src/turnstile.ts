// 隔音房间门口的转门。门翼跟着人转，完全由显示位置推导，不经过网络；阻挡与没收规则见 shared/level.ts 和 server/room.ts。
import * as THREE from 'three';
import { DOOR, GROUND, ROOMS } from '../../shared/level.ts';

const WINGS = 4, STEP = Math.PI * 2 / WINGS, R = DOOR.hx - 0.07, LOW = GROUND + 0.12, HIGH = DOOR.top - 0.02;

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
  private rotors: { x: number; root: THREE.Group; speed: number }[];

  constructor(scene: THREE.Scene) {
    const badge = sign();
    this.rotors = ROOMS.map(({ side, accent }) => {
      const x = side * DOOR.x, root = new THREE.Group();
      const frame = new THREE.MeshLambertMaterial({ color: accent }), pane = new THREE.MeshLambertMaterial({ color: '#dcecf2', transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false });
      const bar = (w: number, h: number, at: number, y: number, wing: THREE.Object3D) => {
        const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.05), frame);
        m.position.set(at, y, 0); m.castShadow = true;
        wing.add(m);
      };
      for (let i = 0; i < WINGS; i++) {
        const wing = new THREE.Group(), glass = new THREE.Mesh(new THREE.PlaneGeometry(R, HIGH - LOW), pane);
        wing.rotation.y = i * STEP;
        glass.position.set(R / 2, (LOW + HIGH) / 2, 0);
        wing.add(glass);
        bar(R, 0.14, R / 2, LOW + 0.07, wing); bar(R, 0.08, R / 2, HIGH - 0.04, wing); bar(R, 0.06, R / 2, GROUND + 1.05, wing);
        bar(0.05, HIGH - LOW, R - 0.025, (LOW + HIGH) / 2, wing);
        root.add(wing);
      }
      root.position.set(x, 0, DOOR.z);
      root.rotation.y = STEP / 2;
      const plate = new THREE.Mesh(new THREE.CircleGeometry(0.27, 32), badge);
      plate.position.set(x, DOOR.top + 0.4, DOOR.z - DOOR.hz + 0.02); plate.rotation.y = Math.PI;
      scene.add(root, plate);
      return { x, root, speed: 0 };
    });
  }

  update(people: Iterable<{ x: number; y: number; z: number }>, dt: number) {
    const all = [...people];
    for (const r of this.rotors) {
      let near = R + 0.2, angle: number | null = null;
      for (const p of all) {
        const dx = p.x - r.x, dz = p.z - DOOR.z, d = Math.hypot(dx, dz);
        if (d < near && p.y < DOOR.top) { near = d; angle = Math.atan2(-dz, dx); }
      }
      if (angle === null) { r.speed *= Math.exp(-1.6 * dt); r.root.rotation.y += r.speed * dt; continue; } // 人走后靠惯性再转一会儿
      // 让人始终处在两扇门翼的正中：转到最近的那个等价角度
      const off = angle + STEP / 2 - r.root.rotation.y, turn = (off - Math.round(off / STEP) * STEP) * (1 - Math.exp(-16 * dt));
      r.root.rotation.y += turn;
      if (dt > 0) r.speed += (Math.max(-6, Math.min(6, turn / dt)) - r.speed) * Math.min(1, dt * 10);
    }
  }
}

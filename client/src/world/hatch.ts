// 升降门：开着时升进上方的墙里。位置来自各关卡的 layout.ts，开关由关卡的服务器规则决定。
import * as THREE from 'three';
import { type DoorState, hatches } from '../../../shared/world/map.ts';
import type { LevelContext } from '../levels/level.ts';
import { doorSound } from './sounds.ts';

const RISE_SECONDS = 0.35, PEEK = 0.08; // 升起后底边露出一点，看得出这里有门

export class Hatches {
  private panels: THREE.Object3D[];
  private state: DoorState;
  private sound: LevelContext['sound'];

  /** state：和推拉门共用的那一份，预测移动时用 */
  constructor(scene: THREE.Scene, state: DoorState, sound: LevelContext['sound']) {
    this.state = state; this.sound = sound;
    const dark = new THREE.MeshLambertMaterial({ color: '#26303a' });
    this.panels = hatches.map((h) => {
      const root = new THREE.Group(), tall = h.top - h.y;
      const box = (y: number, height: number, extra: number, material: THREE.Material) => {
        const m = new THREE.Mesh(new THREE.BoxGeometry(h.hx * 2 + extra, height, h.hz * 2 + extra), material);
        m.position.y = y; m.castShadow = m.receiveShadow = true;
        root.add(m);
      };
      box(tall / 2, tall, 0, new THREE.MeshLambertMaterial({ color: h.accent }));
      for (const y of [0.3, tall / 2, tall - 0.3]) box(y, 0.12, 0.02, dark); // 横向的加强条
      root.position.set(h.x, h.y, h.z);
      scene.add(root);
      return root;
    });
  }

  /** animate 为假时直接到位：刚进房间，门早就是这样了 */
  receive(open: number[], animate: boolean) {
    hatches.forEach((h, i) => {
      const next = open.includes(i);
      if (next !== this.state.isOpen(i)) {
        this.state.setHatch(i, next);
        if (animate) this.sound(doorSound(!next), { x: h.x, y: h.y + 1, z: h.z }, 0.7);
      }
      if (!animate) this.panels[i].position.y = this.goal(i);
    });
  }

  /** 门板此刻升起了多高（米），给画在门上的东西用 */
  lift(i: number) { return this.panels[i].position.y - hatches[i].y; }

  private goal(i: number) { const h = hatches[i]; return this.state.isOpen(i) ? h.top - PEEK : h.y; }

  update(dt: number) {
    this.panels.forEach((p, i) => {
      const h = hatches[i], step = (h.top - h.y) / RISE_SECONDS * dt, gap = this.goal(i) - p.position.y;
      p.position.y += Math.max(-step, Math.min(step, gap));
    });
  }
}

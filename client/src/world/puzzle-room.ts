// 解谜房的推拉门和门按钮。位置来自各关卡的 layout.ts，规则见 server/room.ts 的 toggleDoors。
import * as THREE from 'three';
import { SLIDE_SECONDS } from '../../../shared/levels/level.ts';
import { DoorState, puzzleRooms } from '../../../shared/world/map.ts';
import { doorSound } from './sounds.ts';

/** 在某处播放音效。门在墙上，门里门外都要听得到，不能按隔音房间屏蔽 */
type Sound = (samples: Float32Array<ArrayBuffer>, at: { x: number; y: number; z: number }, volume: number) => void;

const PEEK = 0.1; // 打开后门板在门洞里露出一点边，看得出这里有门

/** 按钮上的图标：门开着时是两个相对的箭头（合上），关着时相背（打开） */
function icon(shut: boolean) {
  const c = document.createElement('canvas'), g = c.getContext('2d')!;
  c.width = c.height = 128;
  g.fillStyle = '#f2c14e'; g.fillRect(0, 0, 128, 128);
  g.strokeStyle = '#26303a'; g.lineWidth = 11; g.lineCap = g.lineJoin = 'round';
  g.beginPath(); g.moveTo(64, 34); g.lineTo(64, 94); g.stroke();
  for (const s of [-1, 1]) {
    const tip = 64 + s * (shut ? 48 : 18), tail = 64 + s * (shut ? 18 : 48), back = tip + Math.sign(tail - tip) * 13;
    g.beginPath(); g.moveTo(tail, 64); g.lineTo(tip, 64); g.moveTo(back, 51); g.lineTo(tip, 64); g.lineTo(back, 77); g.stroke();
  }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
  return map;
}

export class PuzzleRooms {
  /** 预测移动、准星和语音都按它判断门是开是关 */
  readonly state = new DoorState();
  private views: { panels: { mesh: THREE.Object3D; axis: 'x' | 'z'; shut: number; open: number }[]; caps: THREE.Object3D[]; faces: THREE.MeshLambertMaterial[]; closed: number; moving: number }[];
  private icons = [icon(false), icon(true)];
  private sound: Sound;

  constructor(scene: THREE.Scene, sound: Sound) {
    this.sound = sound;
    const dark = new THREE.MeshLambertMaterial({ color: '#26303a' }), side = new THREE.MeshLambertMaterial({ color: '#f2c14e' });
    this.views = puzzleRooms.map(({ doors, buttons }) => {
      const faces: THREE.MeshLambertMaterial[] = [];
      const panels = doors.map((d) => {
        const axis: 'x' | 'z' = d.along ?? 'x', [half, thick] = axis === 'x' ? [d.hx, d.hz] : [d.hz, d.hx];
        const mesh = new THREE.Group(), h = d.top - d.y, box = (w: number, tall: number, deep: number, mat: THREE.Material, x: number, y: number) => {
          const m = new THREE.Mesh(new THREE.BoxGeometry(w, tall, deep), mat);
          m.position.set(x, y, 0); m.castShadow = m.receiveShadow = true;
          mesh.add(m);
        };
        box(half * 2, h, thick * 2, new THREE.MeshLambertMaterial({ color: d.accent }), 0, h / 2);
        box(0.06, 0.5, thick * 2 + 0.03, dark, -d.slide * (half - 0.2), 1.1); // 拉手，在后合上的那一侧
        const open = d[axis] + d.slide * (half * 2 - PEEK);
        mesh.position.set(d.x, d.y, d.z); mesh.position[axis] = open;
        if (axis === 'z') mesh.rotation.y = -Math.PI / 2; // 上面都按沿 X 滑来拼，转过来后 +X 变成 +Z
        scene.add(mesh);
        return { mesh, axis, shut: d[axis], open };
      });
      const caps = buttons.map((b) => {
        const cap = new THREE.Group(), face = new THREE.MeshLambertMaterial({ map: this.icons[0] }), plate = new THREE.Mesh(new THREE.CircleGeometry(b.r, 32), face);
        plate.position.z = 0.031;
        cap.add(new THREE.Mesh(new THREE.CylinderGeometry(b.r, b.r, 0.06, 32).rotateX(Math.PI / 2), side), plate);
        cap.position.set(b.x, b.y, b.z + b.face * 0.02); cap.rotation.y = b.face > 0 ? 0 : Math.PI;
        scene.add(cap); faces.push(face);
        return cap;
      });
      return { panels, caps, faces, closed: 0, moving: 0 };
    });
  }

  /** animate 为假时直接到位：刚进房间，门早就是这样了 */
  receive(shut: number[], animate: boolean) {
    this.views.forEach((v, i) => {
      const next = shut.includes(i);
      if (next !== this.state.isShut(i)) {
        this.state.set(i, next); v.moving = animate ? SLIDE_SECONDS : 0;
        if (animate) for (const d of puzzleRooms[i].doors) this.sound(doorSound(next), { x: d.x, y: d.y + 1, z: d.z }, 0.7);
      }
      if (!animate) v.closed = next ? 1 : 0;
    });
  }

  /** 门还在滑动，按钮按不动 */
  moving(i: number) { return this.views[i].moving > 0; }

  update(dt: number) {
    this.views.forEach((v, i) => {
      const shut = this.state.isShut(i);
      v.moving = Math.max(0, v.moving - dt);
      v.closed = Math.max(0, Math.min(1, v.closed + (shut ? dt : -dt) / SLIDE_SECONDS));
      const k = v.closed * v.closed * (3 - 2 * v.closed);
      for (const p of v.panels) p.mesh.position[p.axis] = p.open + (p.shut - p.open) * k;
      const press = v.moving > 0 ? -0.015 : 0.02;
      v.caps.forEach((cap, n) => {
        const b = puzzleRooms[i].buttons[n], goal = b.z + b.face * press;
        cap.position.z += (goal - cap.position.z) * (1 - Math.exp(-25 * dt));
      });
      for (const f of v.faces) f.map = this.icons[shut ? 1 : 0];
    });
  }
}

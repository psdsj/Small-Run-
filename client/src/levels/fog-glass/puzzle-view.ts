// 谜题的画面：A 房玻璃上方的屏幕，B 房答案台上的槽和指示灯。状态全用颜色表示，不出现文字。
import * as THREE from 'three';
import { SCREENS, SCREEN_SIZE, SLOTS, TILE_SIZE } from '../../../../shared/levels/fog-glass/layout.ts';
import { SYMBOLS } from '../../../../shared/levels/fog-glass/symbols.ts';
import type { LevelServerMsg } from '../../../../shared/protocol.ts';
import { symbolTexture } from './symbol-art.ts';

type PuzzleMsg = Extract<LevelServerMsg, { t: 'puzzle' }>;
const COLOR = { open: '#ffe9c0', wrong: '#ff5a3c', solved: '#7dff9a' }, EMPTY = '#39434d';

export class PuzzleView {
  private msg: PuzzleMsg = { t: 'puzzle', question: null, filled: SLOTS.map(() => false), state: 'open' };
  private faces: THREE.CanvasTexture[]; private blank: THREE.CanvasTexture;
  private screens: THREE.MeshBasicMaterial[]; private lamps: THREE.MeshBasicMaterial[];

  constructor(scene: THREE.Scene) {
    this.faces = SYMBOLS.map((_, i) => symbolTexture(i, '#ffffff', '#1b242c'));
    this.blank = symbolTexture(null, '#ffffff', '#1b242c');
    this.screens = SCREENS.map(({ x, y, z }) => {
      const material = new THREE.MeshBasicMaterial({ map: this.blank }), face = new THREE.Mesh(new THREE.PlaneGeometry(SCREEN_SIZE - 0.04, SCREEN_SIZE - 0.04), material);
      face.position.set(x - 0.002, y, z); face.rotation.y = -Math.PI / 2; // 朝向 A 房；平面是单面的，从背后看不见
      scene.add(face);
      return material;
    });
    const dark = new THREE.MeshLambertMaterial({ color: '#26303a' });
    this.lamps = SLOTS.map(({ x, y, z, front }) => {
      const floor = y - TILE_SIZE / 2, w = TILE_SIZE + 0.08;
      const plate = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.012, w), dark), material = new THREE.MeshBasicMaterial({ color: EMPTY });
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.05, w), material);
      plate.position.set(x, floor + 0.006, z); lamp.position.set(front - 0.01, floor - 0.06, z);
      scene.add(plate, lamp);
      return material;
    });
  }

  receive(msg: PuzzleMsg) { this.msg = msg; }

  update() {
    const { question, filled, state } = this.msg;
    // 完成时稳定发绿光；放错时一明一暗
    const pulse = state === 'wrong' ? 0.6 + 0.4 * Math.sin(performance.now() / 110) : 1;
    this.screens.forEach((m, i) => {
      m.map = question ? this.faces[question[i]] : this.blank;
      m.color.set(state === 'solved' ? COLOR.solved : COLOR.open);
    });
    this.lamps.forEach((m, i) => { m.color.set(filled[i] || state === 'solved' ? COLOR[state] : EMPTY).multiplyScalar(pulse); });
  }
}

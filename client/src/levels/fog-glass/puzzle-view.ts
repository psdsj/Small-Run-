// 谜题的画面：A 房玻璃上方的屏幕，B 房答案台上的槽和指示灯、结果显示器、提交按钮。状态用颜色和表情表示，不出现文字。
import * as THREE from 'three';
import { BUTTON, DISPLAY, SCREENS, SCREEN_SIZE, SLOTS, TILE_SIZE } from '../../../../shared/levels/fog-glass/layout.ts';
import { aimAt } from '../../../../shared/levels/fog-glass/puzzle.ts';
import { SYMBOLS } from '../../../../shared/levels/fog-glass/symbols.ts';
import type { LevelServerMsg } from '../../../../shared/protocol.ts';
import type { PropKind } from '../../../../shared/world/props.ts';
import type { View } from '../../net/session.ts';
import { Confetti } from './confetti.ts';
import { faceTexture, RIGHT, WAITING, WRONG } from './faces.ts';
import { symbolTexture } from './symbol-art.ts';

type PuzzleMsg = Extract<LevelServerMsg, { t: 'puzzle' }>;
const COLOR = { idle: '#8f8672', open: '#ffe9c0', judging: '#ffe9c0', wrong: '#ff5a3c', solved: '#7dff9a' }, EMPTY = '#39434d';

export class PuzzleView {
  private msg: PuzzleMsg = { t: 'puzzle', question: null, filled: SLOTS.map(() => false), state: 'idle', face: 0 };
  private faces: THREE.CanvasTexture[]; private blank: THREE.CanvasTexture;
  private screens: THREE.MeshBasicMaterial[]; private lamps: THREE.MeshBasicMaterial[];

  private emotes: THREE.CanvasTexture[]; // 4 个等待的表情，然后是对、错
  private emote: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>; private age = 0; // 当前表情出现多久了
  private cap: THREE.Mesh<THREE.CylinderGeometry, THREE.MeshLambertMaterial>;
  private confetti: Confetti;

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
    const back = new THREE.Mesh(new THREE.PlaneGeometry(DISPLAY.w, DISPLAY.h), new THREE.MeshBasicMaterial({ color: '#1b242c' }));
    this.emotes = [...WAITING, RIGHT, WRONG].map(faceTexture);
    this.emote = new THREE.Mesh(new THREE.PlaneGeometry(DISPLAY.w, DISPLAY.h), new THREE.MeshBasicMaterial({ map: this.emotes[0], transparent: true }));
    back.position.set(DISPLAY.x - 0.002, DISPLAY.y, DISPLAY.z); this.emote.position.set(DISPLAY.x - 0.006, DISPLAY.y, DISPLAY.z);
    back.rotation.y = this.emote.rotation.y = -Math.PI / 2;
    this.emote.scale.setScalar(0);
    this.cap = new THREE.Mesh(new THREE.CylinderGeometry(BUTTON.r, BUTTON.r, 0.06, 32), new THREE.MeshLambertMaterial({ color: '#e4572e' }));
    this.cap.rotation.z = Math.PI / 2; this.cap.position.set(BUTTON.x - 0.02, BUTTON.y, BUTTON.z);
    scene.add(back, this.emote, this.cap);
    this.confetti = new Confetti(scene);
  }

  receive(msg: PuzzleMsg) {
    const { state, face } = this.msg;
    if (msg.state !== state || msg.face !== face) this.age = 0;
    if (msg.state === 'solved' && state === 'judging') this.confetti.start(); // 完成之后才进来的人看不到彩纸
    this.msg = msg;
  }

  canUse(me: View, held: PropKind | null) { return aimAt(me, me.yaw, me.pitch, held === 'tile', this.msg.state) !== null; }

  update(dt: number) {
    const { question, filled, state } = this.msg;
    // 完成时稳定发绿光；放错时一明一暗
    const pulse = state === 'wrong' ? 0.6 + 0.4 * Math.sin(performance.now() / 110) : 1;
    this.screens.forEach((m, i) => {
      m.map = question ? this.faces[question[i]] : this.blank;
      m.color.set(state === 'solved' ? COLOR.solved : COLOR.open);
    });
    this.lamps.forEach((m, i) => { m.color.set(filled[i] || state === 'solved' ? COLOR[state] : EMPTY).multiplyScalar(pulse); });

    this.age += dt;
    const shown = state === 'judging' ? this.msg.face : state === 'solved' ? WAITING.length : state === 'wrong' ? WAITING.length + 1 : -1;
    if (shown >= 0) this.emote.material.map = this.emotes[shown];
    // 弹出来，略微过头再收回。最大约 1.1 倍，表情四周留了空，不会超出屏幕
    this.emote.scale.setScalar(shown < 0 ? 0 : 1 - Math.exp(-9 * this.age) * Math.cos(16 * this.age));
    this.emote.position.y = DISPLAY.y + (state === 'solved' ? 0.03 * Math.abs(Math.sin(this.age * 5)) : 0);
    // 按下后陷进去变暗，能再按时弹回来
    const ready = state === 'open' || state === 'wrong', goal = BUTTON.x - (ready ? 0.02 : -0.015);
    this.cap.position.x += (goal - this.cap.position.x) * (1 - Math.exp(-25 * dt));
    this.cap.material.color.set(ready ? '#e4572e' : '#8a3a24');
    this.confetti.update(dt);
  }
}

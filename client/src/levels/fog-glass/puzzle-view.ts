// 谜题的画面：A 房玻璃上方的屏幕，B 房答案台上的槽和指示灯、结果显示器、提交按钮。状态用颜色和表情表示，不出现文字。
import * as THREE from 'three';
import { BUTTON, DISPLAY, SLOTS, TILE_SIZE } from '../../../../shared/levels/fog-glass/layout.ts';
import { aimAt, FACES } from '../../../../shared/levels/fog-glass/puzzle.ts';
import { DEV_TOOLS } from '../../../../shared/flags.ts';
import type { SoundList } from '../../sound-preview.ts';
import type { LevelServerMsg } from '../../../../shared/protocol.ts';
import type { PropKind } from '../../../../shared/world/props.ts';
import type { View } from '../../net/session.ts';
import type { LevelContext } from '../level.ts';
import { pressSound, woodSound } from '../../world/sounds.ts';
import { rightSound, waitSound, wrongSound } from './result-sounds.ts';
import { Confetti } from './confetti.ts';
import { faceTexture, RIGHT, WAITING, WRONG } from './faces.ts';
import { ScreenReels } from './screen-reels.ts';

type PuzzleMsg = Extract<LevelServerMsg, { t: 'puzzle' }>;
const COLOR = { idle: '#8f8672', drawing: '#ffe9c0', open: '#ffe9c0', judging: '#ffe9c0', wrong: '#ff5a3c', solved: '#7dff9a' }, EMPTY = '#39434d';

export class PuzzleView {
  private msg: PuzzleMsg = { t: 'puzzle', question: null, filled: SLOTS.map(() => false), state: 'idle', face: 0 };
  private screens: ScreenReels; private lamps: THREE.MeshBasicMaterial[];

  private emotes: THREE.CanvasTexture[]; // 4 个等待的表情，然后是对、错
  private emote: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>; private age = 0; // 当前表情出现多久了
  private cap: THREE.Mesh<THREE.CylinderGeometry, THREE.MeshLambertMaterial>;
  private confetti: Confetti;

  private sound: LevelContext['sound'];

  constructor(scene: THREE.Scene, sound: LevelContext['sound']) {
    this.sound = sound;
    this.screens = new ScreenReels(scene, sound);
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
    // 声音从显示器传出，隔音照旧：A 房只看得到表情，听不到
    if (msg.state === 'judging' && state !== 'judging') this.sound(pressSound(), BUTTON, 0.6);
    if (msg.state === 'judging' && (state !== 'judging' || msg.face !== face)) this.sound(waitSound(msg.face), DISPLAY, 0.45);
    else if (state === 'judging' && msg.state === 'solved') this.sound(rightSound(), DISPLAY, 0.6);
    else if (state === 'judging' && msg.state === 'wrong') this.sound(wrongSound(), DISPLAY, 0.6);
    this.screens.receive(msg.state === 'drawing', msg.question);
    this.msg = msg;
  }

  /** 给音效预览面板列出来 */
  get sounds(): SoundList {
    if (!DEV_TOOLS) return {};
    const waits = Object.fromEntries(Array.from({ length: FACES }, (_, i) => [`等结果 ${i + 1}`, () => waitSound(i)]));
    return { ...this.screens.sounds, 答案板入槽: woodSound, 提交按钮: pressSound, ...waits, 答对: rightSound, 答错: wrongSound };
  }

  /** 有人把牌放进了槽。编号来自网络，不认识的忽略 */
  placed(slot: number) { if (SLOTS[slot]) this.sound(woodSound(), SLOTS[slot], 0.7); }

  canUse(me: View, held: PropKind | null) { return aimAt(me, me.yaw, me.pitch, held === 'tile', this.msg.state) !== null; }

  update(dt: number) {
    const { filled, state } = this.msg;
    // 完成时稳定发绿光；放错时一明一暗
    const pulse = state === 'wrong' ? 0.6 + 0.4 * Math.sin(performance.now() / 110) : 1;
    this.screens.update(dt, state === 'solved' ? COLOR.solved : COLOR.open);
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

// 「摸黑的迷宫」的画面：总控室的地图、码表、图形按钮、答案台，迷宫里的摩斯机和升降门旁的图形。规则见 server/levels/maze.ts。
import * as THREE from 'three';
import { DEV_TOOLS } from '../../../../shared/flags.ts';
import { CHART, CONTROL, DISPLAY, type Fixture, FLOOR, GLYPH_BUTTONS, GLYPHS, HATCHES, LOBBY, MAP, PLATE_SIZE, ROOF, SIGN_SIZE, SIGNS, SITE, SLOTS, STATIONS, SUBMIT } from '../../../../shared/levels/maze/layout.ts';
import { codeSeconds, lit } from '../../../../shared/levels/maze/morse.ts';
import { aimAt } from '../../../../shared/levels/maze/puzzle.ts';
import { FACES } from '../../../../shared/levels/fog-glass/puzzle.ts';
import { inZone } from '../../../../shared/levels/level.ts';
import type { LevelServerMsg } from '../../../../shared/protocol.ts';
import { hatches } from '../../../../shared/world/map.ts';
import type { PropKind } from '../../../../shared/world/props.ts';
import type { View } from '../../net/session.ts';
import type { SoundList } from '../../sound-preview.ts';
import { lighting } from '../../world/lighting.ts';
import { pressSound, woodSound } from '../../world/sounds.ts';
import { faceTexture, RIGHT, WAITING, WRONG } from '../fog-glass/faces.ts';
import { rightSound, waitSound, wrongSound } from '../fog-glass/result-sounds.ts';
import type { FrameInfo, LevelContext, LevelView } from '../level.ts';
import { Chart, glyphTexture, MazeMap, pipTexture } from './art.ts';
import { MazeGm } from './gm.ts';
import { morseSound } from './morse-sound.ts';

type MazeMsg = Extract<LevelServerMsg, { t: 'maze' }>;
const LAMP = { idle: '#8f8672', open: '#ffe9c0', judging: '#ffe9c0', wrong: '#ff5a3c', solved: '#7dff9a' }, EMPTY = '#39434d';
const MAP_EVERY = 0.1; // 地图上的人多久更新一次（秒）
const FLASH = 4;       // 摩斯机亮起时照亮周围的光强；射程很短，免得透过墙照进旁边的路

type Cap = { root: THREE.Object3D; at: Fixture; material: THREE.MeshBasicMaterial };

export class MazeView implements LevelView {
  private msg: MazeMsg = { t: 'maze', state: 'idle', face: 0, filled: SLOTS.map(() => false), chart: null, order: null, glyphs: null, pressed: [], solo: false, forced: [] };
  private sound: LevelContext['sound'];
  private lamp = new THREE.PointLight('#fff0d8', 0, 16, 1.2);
  private lobbyLamp = new THREE.PointLight('#fff0d8', 0, 9, 1.2);
  private flash = new THREE.PointLight('#ffd9a0', 0, 2.5, 1.5); // 所有摩斯机共用一盏，挪到正在响的那台前面
  private chart = new Chart(); private map = new MazeMap(); private mapAge = Infinity;
  private slotLamps: THREE.MeshBasicMaterial[];
  private glyphMaps = [...Array.from({ length: GLYPHS }, (_, i) => glyphTexture(i)), glyphTexture(null)];
  private glyphCaps: Cap[]; private signs: { root: THREE.Object3D; material: THREE.MeshBasicMaterial }[];
  private stations: (Cap & { bulb: THREE.MeshBasicMaterial; code: number; t: number })[];
  private emotes = [...WAITING, RIGHT, WRONG].map(faceTexture);
  private emote: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>; private age = 0;
  private submit: THREE.Mesh<THREE.CylinderGeometry, THREE.MeshLambertMaterial>;

  private gm: MazeGm | null;

  constructor({ scene, sound, send, gm }: LevelContext) {
    this.sound = sound;
    this.gm = DEV_TOOLS && gm ? new MazeGm(gm, send) : null;
    const ink = new THREE.MeshLambertMaterial({ color: '#26303a' });
    /** 贴在墙上、正面朝 (nx, nz) 的一组东西；组内朝前是 +Z */
    const mount = (at: { x: number; y: number; z: number }, nx: number, nz: number) => { const g = new THREE.Group(); g.position.set(at.x, at.y, at.z); g.rotation.y = Math.atan2(nx, nz); scene.add(g); return g; };
    const sheet = (root: THREE.Object3D, w: number, h: number, material: THREE.Material, z = 0.004) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), material); m.position.z = z; root.add(m); return m; };

    const hang = FLOOR + 4; // 屋顶很高，灯用一根线垂下来
    for (const [lamp, x, z] of [[this.lamp, SITE.x + 6.5, SITE.z + 3.2], [this.lobbyLamp, (LOBBY.x[0] + LOBBY.x[1]) / 2, SITE.z + 3.2]] as const) {
      const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.05, 24), new THREE.MeshBasicMaterial({ color: '#fff6e2' }));
      const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, ROOF - hang, 8), ink);
      lamp.position.set(x, hang - 0.3, z); shade.position.set(x, hang, z); cord.position.set(x, (ROOF + hang) / 2, z);
      scene.add(lamp, shade, cord);
    }
    scene.add(this.flash);

    sheet(mount(CHART, -1, 0), CHART.w, CHART.h, new THREE.MeshBasicMaterial({ map: this.chart.map }));
    sheet(mount(MAP, 0, 1), MAP.w, MAP.h, new THREE.MeshBasicMaterial({ map: this.map.map }));

    this.slotLamps = SLOTS.map(({ x, y, front }, i) => {
      const root = mount({ x, y: y - PLATE_SIZE / 2 - 0.06, z: front }, 0, -1), material = new THREE.MeshBasicMaterial({ color: EMPTY });
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(PLATE_SIZE + 0.08, 0.05, 0.02), material);
      lamp.position.z = 0.01; root.add(lamp);
      sheet(root, 0.16, 0.16, new THREE.MeshLambertMaterial({ map: pipTexture(i) })).position.y = -0.16;
      return material;
    });
    const plates = SLOTS.map(({ x, y, z }) => { const m = new THREE.Mesh(new THREE.BoxGeometry(PLATE_SIZE + 0.08, 0.012, 0.16), ink); m.position.set(x, y - PLATE_SIZE / 2 + 0.006, z); return m; });
    scene.add(...plates);

    const screen = mount(DISPLAY, 0, -1);
    sheet(screen, DISPLAY.w, DISPLAY.h, new THREE.MeshBasicMaterial({ color: '#1b242c' }));
    this.emote = sheet(screen, DISPLAY.w, DISPLAY.h, new THREE.MeshBasicMaterial({ map: this.emotes[0], transparent: true }), 0.008) as typeof this.emote;
    this.emote.scale.setScalar(0);
    this.submit = new THREE.Mesh(new THREE.CylinderGeometry(SUBMIT.r, SUBMIT.r, 0.06, 32).rotateX(Math.PI / 2), new THREE.MeshLambertMaterial({ color: '#e4572e' }));
    mount(SUBMIT, 0, -1).add(this.submit);

    this.glyphCaps = GLYPH_BUTTONS.map((b, i) => {
      const root = new THREE.Group(), material = new THREE.MeshBasicMaterial({ map: this.glyphMaps[i] });
      const body = new THREE.Mesh(new THREE.BoxGeometry(b.r * 2 + 0.04, b.r * 2 + 0.04, 0.06), new THREE.MeshLambertMaterial({ color: '#f2c14e' }));
      root.add(body); sheet(root, b.r * 2, b.r * 2, material, 0.031);
      mount(b, b.nx, b.nz).add(root);
      return { root, at: b, material };
    });
    this.signs = SIGNS.map((s) => {
      const material = new THREE.MeshBasicMaterial({ map: this.glyphMaps[GLYPHS] });
      const root = mount(s, s.nx, s.nz);
      sheet(root, SIGN_SIZE, SIGN_SIZE, material);
      return { root, material };
    });
    // 只闪灯的顶上是灯泡，只出声的是喇叭，看外形就分得出
    const brass = new THREE.MeshLambertMaterial({ color: '#c2974a' });
    const speaker = () => {
      const g = new THREE.Group(), part = (geo: THREE.BufferGeometry, x: number, y: number, z: number, material: THREE.Material) => { const m = new THREE.Mesh(geo, material); m.position.set(x, y, z); g.add(m); };
      part(new THREE.CylinderGeometry(0.13, 0.13, 0.02, 32).rotateX(Math.PI / 2), 0, 0, 0.01, brass);
      for (let i = 0; i < 7; i++) { const y = (i - 3) * 0.03; part(new THREE.BoxGeometry(2 * Math.sqrt(0.11 ** 2 - y * y), 0.012, 0.006), 0, y, 0.021, ink); }
      return g;
    };
    this.stations = STATIONS.map((at) => {
      const root = new THREE.Group(), material = new THREE.MeshBasicMaterial(), bulb = new THREE.MeshBasicMaterial(), holder = mount(at, at.nx, at.nz);
      root.add(new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.06, 32).rotateX(Math.PI / 2), material));
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.1, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2), bulb);
      const top = at.by === 'light' ? lamp : speaker();
      top.position.y = 0.3;
      holder.add(root, top);
      return { root, at, material, bulb, code: -1, t: Infinity };
    });
  }

  receive(msg: LevelServerMsg) {
    if (msg.t === 'plated') { if (SLOTS[msg.slot]) this.sound(woodSound(), SLOTS[msg.slot], 0.7); return; }
    if (msg.t === 'morse') {
      const s = this.stations[msg.station], samples = morseSound(msg.code);
      if (!s || !samples) return;
      s.code = msg.code; s.t = 0;
      this.sound(pressSound(), s.at, 0.5);
      if (STATIONS[msg.station].by === 'sound') this.sound(samples, s.at, 0.6);
      return;
    }
    if (msg.t !== 'maze') return;
    const { state, face, pressed, chart } = this.msg;
    if (msg.state !== state || msg.face !== face) this.age = 0;
    if (msg.state === 'judging' && state !== 'judging') this.sound(pressSound(), SUBMIT, 0.6);
    if (msg.state === 'judging' && (state !== 'judging' || msg.face !== face)) this.sound(waitSound(msg.face), DISPLAY, 0.45);
    else if (state === 'judging' && msg.state === 'solved') this.sound(rightSound(), DISPLAY, 0.6);
    else if (state === 'judging' && msg.state === 'wrong') this.sound(wrongSound(), DISPLAY, 0.6);
    for (const i of msg.pressed) if (!pressed.includes(i) && GLYPH_BUTTONS[i]) this.sound(pressSound(), GLYPH_BUTTONS[i], 0.6);
    if (String(msg.chart) !== String(chart)) this.chart.draw(msg.chart);
    if (msg.state === 'idle') for (const s of this.stations) s.t = Infinity;
    this.msg = msg; this.mapAge = Infinity;
    if (DEV_TOOLS) this.gm?.receive(msg);
  }

  get sounds() {
    const list: SoundList = DEV_TOOLS ? {
      摩斯机: () => morseSound(0)!, 图形按钮: pressSound, 图案板入槽: woodSound,
      ...Object.fromEntries(Array.from({ length: FACES }, (_, i) => [`等结果 ${i + 1}`, () => waitSound(i)])), 答对: rightSound, 答错: wrongSound,
    } : {};
    return { title: '第二关', list };
  }

  private busy = (i: number) => this.stations[i].t < codeSeconds(Math.max(0, this.stations[i].code));

  canUse(me: View, held: PropKind | null) { return aimAt(me, me.yaw, me.pitch, held === 'plate', this.msg.state, this.busy) !== null; }

  update(dt: number, _night: number, { dark, me, players, isOpen, lift }: FrameInfo) {
    const { state, filled, glyphs, order, pressed, face } = this.msg, ease = 1 - Math.exp(-25 * dt);
    // 点光源会透过墙：人在迷宫里时关掉总控室和门厅的灯
    this.lamp.intensity = dark ? 0 : lighting.roomLamp * 1.6;
    this.lobbyLamp.intensity = dark ? 0 : lighting.roomLamp;

    const open = (i: number) => isOpen(hatches.indexOf(HATCHES[i]));
    if (DEV_TOOLS) this.gm?.update(dt, order, players, me);
    this.mapAge += dt;
    if (this.mapAge > MAP_EVERY && (this.mapAge === Infinity || (me && inZone(CONTROL, me.x, me.y + 0.1, me.z)))) {
      this.map.draw(order, open, players);
      this.mapAge = 0;
    }

    const pulse = state === 'wrong' ? 0.6 + 0.4 * Math.sin(performance.now() / 110) : 1;
    this.slotLamps.forEach((m, i) => { m.color.set(filled[i] || state === 'solved' ? LAMP[state] : EMPTY).multiplyScalar(pulse); });
    this.age += dt;
    const shown = state === 'judging' ? face : state === 'solved' ? WAITING.length : state === 'wrong' ? WAITING.length + 1 : -1;
    if (shown >= 0) this.emote.material.map = this.emotes[shown];
    this.emote.scale.setScalar(shown < 0 ? 0 : 1 - Math.exp(-9 * this.age) * Math.cos(16 * this.age));
    const ready = state === 'open' || state === 'wrong';
    this.submit.position.z += ((ready ? 0.02 : -0.015) - this.submit.position.z) * ease;
    this.submit.material.color.set(ready ? '#e4572e' : '#8a3a24');

    this.glyphCaps.forEach(({ root, material }, i) => {
      root.position.z += ((pressed.includes(i) ? -0.02 : 0.03) - root.position.z) * ease;
      material.color.setScalar(state === 'idle' ? 0.35 : pressed.includes(i) ? 1 : 0.75);
    });
    this.signs.forEach(({ root, material: m }, i) => {
      const { hatch, y } = SIGNS[i], glyph = glyphs?.[hatch];
      root.position.y = y + lift(hatches.indexOf(HATCHES[hatch]));
      m.map = this.glyphMaps[glyph ?? GLYPHS]; m.color.setScalar(lighting.darkGlow);
    });

    this.flash.intensity = 0;
    for (const [i, s] of this.stations.entries()) {
      s.t += dt;
      const on = STATIONS[i].by === 'light' && s.code >= 0 && lit(s.code, s.t), busy = this.busy(i);
      s.bulb.color.set(on ? '#fff3c4' : '#5a4a2a').multiplyScalar(on ? 1 : lighting.darkGlow);
      s.material.color.set('#e4572e').multiplyScalar(state === 'idle' || busy ? lighting.darkGlow * 0.3 : lighting.darkGlow);
      s.root.position.z += ((busy ? -0.015 : 0.03) - s.root.position.z) * ease;
      // 同理，灯光也会透到总控室
      if (on && dark) { this.flash.intensity = FLASH; this.flash.position.set(s.at.x + s.at.nx * 0.35, s.at.y + 0.3, s.at.z + s.at.nz * 0.35); }
    }
  }
}

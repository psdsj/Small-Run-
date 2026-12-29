// 关卡大厅里要单独画的部分：每一关的按钮和顶灯。房间是 Solid，由 world.ts 画；规则见 shared/player/interact.ts 的 pickLevel。
import * as THREE from 'three';
import { LEVEL_IDS, type LevelId } from '../../../shared/levels/sites.ts';
import { HALL_LAMP, LEVEL_BUTTON_SIZE, LEVEL_BUTTONS } from '../../../shared/world/level-hall.ts';
import { levelSite } from '../../../shared/world/terrain.ts';
import { lighting } from './lighting.ts';
import { pressSound, warpSound } from './sounds.ts';

type Pen = CanvasRenderingContext2D;
const SIZE = 512, INK = '#26303a', PAPER = '#f4efe6';
const DOWN = 0.25; // 按下去多久弹回来（秒）

/** 每一关画什么，画布 512 见方，最下面一条留给圆点。不能有文字；加关卡时在这里加一幅 */
const PICTURES: Record<LevelId, (g: Pen) => void> = {
  // 橙蓝两间，中间一块起雾的玻璃，上面有手指画的一笔
  'fog-glass': (g) => {
    g.fillStyle = '#dc8a5c'; g.fillRect(0, 0, 256, 420); g.fillStyle = '#6f9fc4'; g.fillRect(256, 0, 256, 420);
    g.fillStyle = PAPER; g.fillRect(96, 60, 320, 300); g.fillStyle = '#cfe0e6'; g.fillRect(116, 80, 280, 260);
    g.strokeStyle = '#4d7f92'; g.lineWidth = 22; g.lineCap = g.lineJoin = 'round';
    g.beginPath(); g.arc(256, 210, 78, 0.5, 5.6); g.arc(256, 210, 34, 5.6, 9.2); g.stroke();
  },
  // 黑暗里的迷宫，深处一点灯光
  maze: (g) => {
    g.fillStyle = '#16222b'; g.fillRect(0, 0, 512, 420);
    g.strokeStyle = '#8fd6cf'; g.lineWidth = 18; g.lineCap = 'square';
    for (const line of [[[230, 40], [70, 40], [70, 380], [442, 380], [442, 40], [310, 40]], [[230, 40], [230, 130], [150, 130], [150, 300], [250, 300]], [[362, 120], [362, 300], [330, 300]], [[310, 120], [310, 210], [230, 210]]]) {
      g.beginPath(); line.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke();
    }
    g.fillStyle = '#f2c14e'; g.beginPath(); g.arc(290, 255, 20, 0, 7); g.fill();
  },
  // 架在球上的斜板，小球正往洞那边滚
  balance: (g) => {
    g.fillStyle = '#9fd0cb'; g.fillRect(0, 0, 512, 420);
    g.fillStyle = '#3d6fb6'; g.beginPath(); g.arc(256, 330, 84, 0, 7); g.fill();
    g.save(); g.translate(256, 226); g.rotate(0.2);
    g.fillStyle = '#f2c14e'; g.fillRect(-215, -20, 430, 44);
    g.fillStyle = INK; g.fillRect(105, -20, 66, 32);
    g.fillStyle = '#e4572e'; g.beginPath(); g.arc(-70, -56, 36, 0, 7); g.fill();
    g.restore();
  },
};

function picture(level: LevelId, order: number) {
  const c = document.createElement('canvas'), g = c.getContext('2d')!;
  c.width = c.height = SIZE;
  PICTURES[level](g);
  g.fillStyle = PAPER; g.fillRect(0, 420, SIZE, 92);
  g.fillStyle = INK;
  for (let i = 0; i <= order; i++) { g.beginPath(); g.arc(SIZE / 2 + (i - order / 2) * 54, 466, 18, 0, 7); g.fill(); }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
  return map;
}

export class LevelHall {
  private lamp = new THREE.PointLight('#fff0d8', lighting.roomLamp, 10, 1.2);
  private caps: { root: THREE.Group; down: number }[];
  private sound: (samples: Float32Array<ArrayBuffer>, at: { x: number; y: number; z: number }, volume: number) => void;

  constructor(scene: THREE.Scene, sound: LevelHall['sound']) {
    this.sound = sound;
    const rim = new THREE.MeshLambertMaterial({ color: '#f2c14e' });
    this.caps = LEVEL_BUTTONS.map(({ level, x, y, z }, i) => {
      const root = new THREE.Group(), s = LEVEL_BUTTON_SIZE;
      const face = new THREE.Mesh(new THREE.PlaneGeometry(s - 0.08, s - 0.08), new THREE.MeshLambertMaterial({ map: picture(level, i) }));
      face.position.z = 0.036;
      root.add(new THREE.Mesh(new THREE.BoxGeometry(s, s, 0.07), rim), face);
      root.position.set(x, y, z); root.rotation.y = Math.PI;
      scene.add(root);
      return { root, down: 0 };
    });
    const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.05, 24), new THREE.MeshBasicMaterial({ color: '#fff6e2' }));
    shade.position.set(HALL_LAMP.x, HALL_LAMP.ceiling - 0.03, HALL_LAMP.z);
    this.lamp.position.set(HALL_LAMP.x, HALL_LAMP.y, HALL_LAMP.z);
    scene.add(shade, this.lamp);
  }

  /** 有人按了第几关的按钮。按钮旁边和那一关门前的人都听得到 */
  press(i: number) {
    if (!this.caps[i]) return;
    this.caps[i].down = DOWN;
    const at = LEVEL_BUTTONS[i], site = levelSite(LEVEL_IDS[i]);
    this.sound(pressSound(), at, 0.6); this.sound(warpSound(), at, 0.5);
    this.sound(warpSound(), { x: site.x, y: at.y, z: site.z - 6 }, 0.5);
  }

  update(dt: number) {
    this.lamp.intensity = lighting.roomLamp;
    this.caps.forEach((c, i) => {
      c.down = Math.max(0, c.down - dt);
      const goal = LEVEL_BUTTONS[i].z - (c.down ? -0.02 : 0.03);
      c.root.position.z += (goal - c.root.position.z) * (1 - Math.exp(-25 * dt));
    });
  }
}

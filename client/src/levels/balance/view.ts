// 「平衡板」的画面：会倾斜的迷宫、小球和洞、支撑的球、灯和按钮。规则见 server/levels/balance.ts。
import * as THREE from 'three';
import { DEV_TOOLS } from '../../../../shared/flags.ts';
import { BALL_R, type Bar, BASE, board, BOTTOM, BUTTON, fences, GLASS, HOLE_R, LAMPS, MAZES, PIVOT_R, RAIL, rails, THICK, TOP } from '../../../../shared/levels/balance/layout.ts';
import { aimAt } from '../../../../shared/levels/balance/puzzle.ts';
import type { LevelServerMsg } from '../../../../shared/protocol.ts';
import { boards } from '../../../../shared/world/map.ts';
import { PALETTE } from '../../../../shared/world/solid.ts';
import { GROUND } from '../../../../shared/world/terrain.ts';
import type { View } from '../../net/session.ts';
import type { SoundList } from '../../sound-preview.ts';
import { lighting } from '../../world/lighting.ts';
import { pressSound } from '../../world/sounds.ts';
import { rightSound } from '../fog-glass/result-sounds.ts';
import type { FrameInfo, LevelContext, LevelView } from '../level.ts';
import { creakSound, dropSound, hitSound, rollSound } from './sounds.ts';
import { createTuningPanel, tuning } from './tuning.ts';

const EASE = 14;               // 与 session.ts 抹平自己位置的快慢一致，脚才始终贴着玻璃
const ROLL_EVERY = 0.35;       // 小球每滚多远响一声（米）
const SINK = 0.4, CUP = 0.4;   // 进洞后落下多深；洞底的杯子多深
const DOWN = 0.2;              // 按钮按下去多久弹回来（秒）
const WARM = '#fff0d8', WIN = '#7dff9a';
const lambert = (color: string) => new THREE.MeshLambertMaterial({ color });

/** 红白两色的球，滚动时看得出在转 */
function ballTexture() {
  const c = document.createElement('canvas'), g = c.getContext('2d')!;
  c.width = 128; c.height = 64;
  g.fillStyle = PALETTE.red; g.fillRect(0, 0, 128, 64);
  g.fillStyle = PALETTE.white; g.fillRect(0, 26, 128, 12);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

export class BalanceView implements LevelView {
  private sound: LevelContext['sound'];
  private panel: ReturnType<typeof createTuningPanel> | null;
  /** 各种规格的画面。plate 跟着倾斜，原点在迷宫中心的底面；base 不动 */
  private sets: { plate: THREE.Group; base: THREE.Group }[]; private size = 0;
  private ball = new THREE.Mesh(new THREE.SphereGeometry(BALL_R, 32, 20), new THREE.MeshLambertMaterial({ map: ballTexture() }));
  private ring = new THREE.MeshBasicMaterial({ color: PALETTE.yellow });
  private bulbs = new THREE.MeshBasicMaterial({ color: WARM });
  private lamps: THREE.PointLight[];
  private cap: THREE.Mesh; private down = 0;
  private goal = { ...MAZES[0].start }; private at = { ...this.goal }; private solved = false; private known = false;
  private tilt = { gx: 0, gz: 0 }; private sunk = 0; private travelled = 0; private speed = 0; private creakIn = 0; private leaning = false;

  constructor({ scene, sound, send, balance: root }: LevelContext) {
    this.sound = sound;
    this.panel = DEV_TOOLS && root ? createTuningPanel(root, (key, value) => send({ t: 'balance-tune', key, value }), () => send({ t: 'balance-reset' })) : null;
    const mesh = (geo: THREE.BufferGeometry, material: THREE.Material, parent: THREE.Object3D, x: number, y: number, z: number, shadow = true) => {
      const m = new THREE.Mesh(geo, material);
      m.position.set(x, y, z); m.castShadow = m.receiveShadow = shadow; parent.add(m);
      return m;
    };
    /** 一批同样材质的方块，合成一次画 */
    const boxes = (list: { x: number; y: number; z: number; w: number; h: number; d: number }[], material: THREE.Material, parent: THREE.Object3D) => {
      const m = new THREE.InstancedMesh(new THREE.BoxGeometry(), material, list.length);
      list.forEach((b, i) => m.setMatrixAt(i, new THREE.Matrix4().makeScale(b.w, b.h, b.d).setPosition(b.x, b.y, b.z)));
      m.castShadow = m.receiveShadow = true; parent.add(m);
    };
    const pane = new THREE.MeshLambertMaterial({ color: '#cfe8ee', transparent: true, opacity: 0.16, depthWrite: false });
    const wood = lambert(PALETTE.blue), frame = lambert(PALETTE.yellow), paper = lambert(PALETTE.white), red = lambert(PALETTE.red), teal = lambert(PALETTE.teal), dark = new THREE.MeshLambertMaterial({ color: '#26303a', side: THREE.DoubleSide });

    // 每种规格各做一套，只显示这个服务器用的
    this.sets = MAZES.map((maze, size) => {
      const { hx, hz, hole, bars, center } = maze, plate = new THREE.Group(), base = new THREE.Group();
      // ---------- 迷宫 ----------
      const outline = new THREE.Shape([[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]].map(([x, y]) => new THREE.Vector2(x, y)));
      outline.holes.push(new THREE.Path().absarc(hole.x, hole.z, HOLE_R, 0, Math.PI * 2, true));
      const floor = new THREE.ExtrudeGeometry(outline, { depth: BASE, bevelEnabled: false, curveSegments: 32 }).rotateX(Math.PI / 2); // 图形的 y 变成 +Z，厚度朝下
      mesh(floor, paper, plate, 0, BASE, 0);
      // 最后四根是外框，顶到玻璃的边上；内墙到玻璃下面为止
      const tall = THICK - BASE, wall = (h: number) => (b: Bar) => ({ x: b.x, y: BASE + h / 2, z: b.z, w: b.hx * 2, h, d: b.hz * 2 });
      boxes(bars.slice(-4).map(wall(tall)), frame, plate);
      boxes(bars.slice(0, -4).map(wall(tall - GLASS)), wood, plate);
      mesh(new THREE.CylinderGeometry(HOLE_R, HOLE_R, CUP, 32, 1, true), dark, plate, hole.x, BASE - CUP / 2, hole.z);
      mesh(new THREE.CircleGeometry(HOLE_R, 32).rotateX(-Math.PI / 2), dark, plate, hole.x, BASE - CUP, hole.z);
      mesh(new THREE.RingGeometry(HOLE_R, HOLE_R + 0.09, 40).rotateX(-Math.PI / 2), this.ring, plate, hole.x, BASE + 0.006, hole.z, false);
      mesh(new THREE.BoxGeometry((hx - 0.31) * 2, GLASS, (hz - 0.31) * 2), pane, plate, 0, THICK - GLASS / 2 - 0.002, 0, false);
      // 护栏：一道扶手、一排立柱，中间是玻璃，不挡视线
      const posts: { x: number; y: number; z: number; w: number; h: number; d: number }[] = [], low = RAIL.height - 0.08;
      for (const s of rails) {
        const r = s.sizes![size], x = r.x - center.x, z = r.z - center.z, n = Math.ceil(Math.max(r.hx, r.hz) / 1.1);
        mesh(new THREE.BoxGeometry(r.hx * 2, 0.08, r.hz * 2), frame, plate, x, THICK + RAIL.height - 0.04, z);
        mesh(new THREE.BoxGeometry(Math.max(0.03, r.hx * 2 - 0.1), low, Math.max(0.03, r.hz * 2 - 0.1)), pane, plate, x, THICK + low / 2, z, false);
        for (let i = 0; i <= n; i++) { const k = i / n * 2 - 1; posts.push({ x: x + k * Math.max(0, r.hx - RAIL.half), y: THICK + low / 2, z: z + k * Math.max(0, r.hz - RAIL.half), w: 0.08, h: low, d: 0.08 }); }
      }
      boxes(posts, frame, plate);
      plate.matrixAutoUpdate = false;
      // ---------- 底下的球和围栏 ----------
      mesh(new THREE.SphereGeometry(PIVOT_R, 48, 32), red, base, center.x, BOTTOM - PIVOT_R, center.z);
      for (const s of fences) {
        const f = s.sizes![size], h = s.y1 - GROUND;
        mesh(new THREE.BoxGeometry(f.hx * 2, h - 0.06, f.hz * 2), pane, base, f.x, GROUND + (h - 0.06) / 2, f.z, false);
        mesh(new THREE.BoxGeometry(f.hx * 2, 0.06, f.hz * 2), teal, base, f.x, s.y1 - 0.03, f.z);
      }
      plate.visible = base.visible = size === 0;
      scene.add(plate, base);
      return { plate, base };
    });
    this.ball.castShadow = this.ball.receiveShadow = true;
    scene.add(this.ball);

    this.lamps = LAMPS.map(({ x, y, z }) => {
      mesh(new THREE.SphereGeometry(0.28, 24, 16), this.bulbs, scene, x, y + 0.2, z, false);
      const lamp = new THREE.PointLight(WARM, 0, 42, 1.1);
      lamp.position.set(x, y + 0.2, z); scene.add(lamp);
      return lamp;
    });
    this.cap = mesh(new THREE.CylinderGeometry(BUTTON.r, BUTTON.r, 0.07, 32), red, scene, BUTTON.x, BUTTON.y, BUTTON.z);
  }

  private get center() { return MAZES[this.size].center; }
  /** 迷宫上某处现在的高度。up：水平时比底面高多少 */
  private height(x: number, z: number, up: number) { return BOTTOM + up + this.tilt.gx * x + this.tilt.gz * z; }
  private place(p: { x: number; z: number }) { return { x: this.center.x + p.x, y: this.height(p.x, p.z, BASE + BALL_R), z: this.center.z + p.z }; }

  receive(msg: LevelServerMsg) {
    if (msg.t === 'balance-config') { Object.assign(tuning, msg.config); this.panel?.refresh(); return; }
    if (msg.t === 'balance-press') { this.down = DOWN; this.sound(pressSound(), BUTTON, 0.6); return; }
    if (msg.t === 'balance-hit') { this.sound(hitSound(), this.place(this.goal), Math.min(1, 0.25 + msg.speed * 0.35)); return; }
    if (msg.t !== 'balance' || !MAZES[msg.size]) return;
    if (msg.size !== this.size) this.resize(msg.size);
    if (this.known && msg.solved && !this.solved) {
      const at = this.place(msg);
      this.sound(dropSound(), at, 0.9); this.sound(rightSound(), { ...at, y: TOP }, 0.7);
    }
    if (!msg.solved) this.sunk = 0;
    if (!this.known || Math.hypot(msg.x - this.goal.x, msg.z - this.goal.z) > 1) this.at = { x: msg.x, z: msg.z }; // 回到起点，不要一路滑过去
    this.goal = { x: msg.x, z: msg.z }; this.solved = msg.solved; this.known = true;
  }

  /** 规格由服务器开服时定，进房间才知道，所以三种都先做好 */
  private resize(size: number) {
    this.size = size; this.at = { ...MAZES[size].start }; this.goal = { ...this.at }; this.tilt = { gx: 0, gz: 0 };
    this.sets.forEach(({ plate, base }, i) => { plate.visible = base.visible = i === size; });
  }

  get sounds() {
    const list: SoundList = DEV_TOOLS ? { 小球滚动: rollSound, 小球撞墙: hitSound, 小球进洞: dropSound, 迷宫转动: creakSound, 过关: rightSound, 重来按钮: pressSound } : {};
    return { title: '第三关', list };
  }

  canUse(me: View) { return aimAt(me, me.yaw, me.pitch); }

  update(dt: number, _night: number, { dark, tilts }: FrameInfo) {
    const k = 1 - Math.exp(-EASE * dt), want = tilts[boards.indexOf(board)], { tilt, at, goal, ball } = this;
    const tx = (want.gx - tilt.gx) * k, tz = (want.gz - tilt.gz) * k;
    tilt.gx += tx; tilt.gz += tz;
    this.creak(dt, Math.hypot(tx, tz));
    // 和碰撞用同一个形状：侧面保持竖直，只有高度随位置变，所以是错切而不是旋转
    const { plate } = this.sets[this.size], { center } = this;
    plate.matrix.set(1, 0, 0, center.x, tilt.gx, 1, tilt.gz, BOTTOM, 0, 0, 1, center.z, 0, 0, 0, 1);
    plate.matrixWorldNeedsUpdate = true;

    const dx = (goal.x - at.x) * k, dz = (goal.z - at.z) * k, moved = Math.hypot(dx, dz);
    at.x += dx; at.z += dz;
    if (moved > 1e-6) ball.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(dz / moved, 0, -dx / moved), moved / BALL_R));
    this.sunk = this.solved ? Math.min(SINK, this.sunk + dt * 2) : 0;
    const p = this.place(at);
    ball.position.set(p.x, p.y - this.sunk, p.z);
    if (dt) this.speed += (moved / dt - this.speed) * k;
    this.travelled += this.solved ? 0 : moved;
    if (this.travelled > ROLL_EVERY) { this.travelled = 0; this.sound(rollSound(), p, Math.min(0.6, 0.12 + this.speed * 0.2)); }

    this.ring.color.set(this.solved ? WIN : PALETTE.yellow).multiplyScalar(this.solved ? 0.8 + 0.2 * Math.sin(performance.now() / 200) : 1);
    this.bulbs.color.set(this.solved ? WIN : WARM);
    for (const lamp of this.lamps) { lamp.color.set(this.solved ? WIN : WARM); lamp.intensity = dark ? 0 : lighting.roomLamp * 4; }
    this.down = Math.max(0, this.down - dt);
    this.cap.position.y += (BUTTON.y + (this.down ? -0.02 : 0.03) - this.cap.position.y) * (1 - Math.exp(-25 * dt));
    if (DEV_TOOLS) this.panel?.show(this.status);
  }

  /** 从静止开始转动时响一声；一直在转就不重复 */
  private creak(dt: number, change: number) {
    this.creakIn = Math.max(0, this.creakIn - dt);
    const rate = dt ? change / dt : 0; // 每秒坡度变多少
    if (rate > 0.02 && !this.leaning && !this.creakIn) { this.leaning = true; this.creakIn = 1.5; this.sound(creakSound(), { ...this.center, y: BOTTOM }, 0.5); }
    else if (rate < 0.005) this.leaning = false;
  }

  /** 调参面板顶部的实时状态 */
  private get status() {
    const deg = (g: number) => Math.atan(Math.abs(g)) * 180 / Math.PI, { gx, gz } = this.tilt;
    return `${this.size + 2} 人规格 · 倾斜 ${deg(Math.hypot(gx, gz)).toFixed(1)}° · 往${gx > 0 ? '西' : '东'} ${deg(gx).toFixed(1)}° · 往${gz > 0 ? '北' : '南'} ${deg(gz).toFixed(1)}°\n小球 ${this.speed.toFixed(2)} 米/秒${this.solved ? ' · 已进洞' : ''}`;
  }
}

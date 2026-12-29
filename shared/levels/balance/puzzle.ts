// 「平衡板」的规则：人的重量怎样压斜迷宫，小球怎样在里面滚。只有服务器运行；坐标都相对迷宫中心。
import { aimOff, BUTTON_SLACK } from '../../player/interact.ts';
import { type Body, DT, RADIUS } from '../../player/sim.ts';
import { probe } from '../../world/solid.ts';
import { type BalanceConfig, defaultConfig } from './config.ts';
import { BALL_R, board, BUTTON, CELL, HOLE_R, MAZES, rails } from './layout.ts';

const GRAVITY = 9.81 * 5 / 7; // 实心球滚下斜面的加速度是滑下来的 5/7
const DEG = Math.PI / 180;
const CATCH = 0.75;           // 球心离洞心不到洞半径的几成才掉得进去

/** 准星是否对着重来的按钮。服务器据此判定，客户端据此点亮准星 */
export const aimAt = (me: { x: number; y: number; z: number; h: number; held: number }, yaw: number, pitch: number) => !me.held && aimOff(me, yaw, pitch, BUTTON) < BUTTON_SLACK;

type Stander = Body & { grounded: boolean };
/** 是否亲自踩在迷宫或它的护栏上。跳起来的那一会儿不算 */
export function onBoard(s: Stander) {
  if (!s.grounded || s.ride || s.held) return false;
  return [board, ...rails].some((o) => { const c = probe(o, s.x, s.z); return c.dist < RADIUS && Math.abs(s.y - c.top) < 0.1; });
}

/** 所有人压出的力矩：每人按离中心多远算，贴着护栏正好是 1。踩在头上的、被抱着的，重量算在最下面那个人脚下 */
export function loadOf(all: ReadonlyMap<number, Stander>, edge: { x: number; z: number }) {
  const clamp = (v: number) => Math.max(-1, Math.min(1, v)), load = { x: 0, z: 0 };
  for (let s of all.values()) {
    for (let i = 0; (s.held || s.ride) && i < 16; i++) { const next = all.get(s.held || s.ride); if (!next) break; s = next; }
    if (!onBoard(s)) continue;
    load.x += clamp((s.x - board.x) / edge.x); load.z += clamp((s.z - board.z) / edge.z);
  }
  return load;
}

export class BalancePuzzle {
  readonly config: BalanceConfig;
  /** 往 +X、+Z 各倾下多少度 */
  tilt = { x: 0, z: 0 };
  /** 第几种规格 */
  readonly size: number;
  ball: { x: number; z: number; vx: number; vz: number };
  solved = false;

  constructor(size = 0, config = defaultConfig()) { this.size = size; this.config = config; this.ball = this.placed; }

  /** 迷宫顶面往 +X、+Z 每米升高多少 */
  get slope() { return { gx: -Math.tan(this.tilt.x * DEG), gz: -Math.tan(this.tilt.z * DEG) }; }

  get maze() { return MAZES[this.size]; }
  private get placed() { return { ...this.maze.start, vx: 0, vz: 0 }; }
  reset() { this.solved = false; this.ball = this.placed; }
  /** 一个 tick。返回小球这一下撞墙的速度，没撞为 0 */
  step(load: { x: number; z: number }) {
    this.lean(load);
    return this.solved ? 0 : this.roll();
  }

  /** 没有人时 load 为 0，迷宫自己回到水平 */
  private lean(load: { x: number; z: number }) {
    const { tiltPerPerson, maxTilt, tiltSpeed, tiltEase } = this.config, { tilt } = this;
    const want = Math.hypot(load.x, load.z) * tiltPerPerson, k = tiltPerPerson * (want > maxTilt ? maxTilt / want : 1);
    const dx = load.x * k - tilt.x, dz = load.z * k - tilt.z, gap = Math.hypot(dx, dz);
    if (gap < 0.005) { tilt.x += dx; tilt.z += dz; return; }
    const move = Math.min(gap, tiltSpeed * DT, Math.max(0.1, gap * tiltEase) * DT) / gap;
    tilt.x += dx * move; tilt.z += dz * move;
  }

  private roll() {
    const { startTilt, rollAccel, rollDrag, maxRoll, bounce, catchSpeed } = this.config, { ball: b } = this, { gx, gz } = this.slope;
    const { bars, hole } = this.maze, pull = GRAVITY * rollAccel * DT, drag = Math.exp(-rollDrag * DT);
    b.vx = (b.vx - gx * pull) * drag; b.vz = (b.vz - gz * pull) * drag;
    // 起动角换算成摩擦：倾斜产生的推力比它小，球就停住
    const speed = Math.hypot(b.vx, b.vz), left = Math.min(maxRoll, Math.max(0, speed - Math.tan(startTilt * DEG) * pull));
    if (speed) { b.vx *= left / speed; b.vz *= left / speed; }
    const n = Math.ceil(left * DT / (BALL_R / 2)) || 1;
    let hit = 0;
    for (let i = 0; i < n; i++) {
      b.x += b.vx * DT / n; b.z += b.vz * DT / n;
      for (const w of bars) {
        const px = Math.max(w.x - w.hx, Math.min(w.x + w.hx, b.x)), pz = Math.max(w.z - w.hz, Math.min(w.z + w.hz, b.z)), d = Math.hypot(b.x - px, b.z - pz);
        if (d >= BALL_R || d < 1e-9) continue;
        const nx = (b.x - px) / d, nz = (b.z - pz) / d, vn = b.vx * nx + b.vz * nz;
        b.x += nx * (BALL_R - d); b.z += nz * (BALL_R - d);
        if (vn >= 0) continue;
        const back = vn < -0.3 ? 1 + bounce : 1; // 轻轻靠着墙时不弹，否则会一直抖
        b.vx -= back * vn * nx; b.vz -= back * vn * nz;
        hit = Math.max(hit, -vn);
      }
      if (Math.hypot(b.x - hole.x, b.z - hole.z) < HOLE_R * CATCH && Math.hypot(b.vx, b.vz) <= catchSpeed) {
        this.solved = true; this.ball = { ...hole, vx: 0, vz: 0 };
        break;
      }
    }
    return hit;
  }
}

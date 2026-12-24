// 角色控制器。纯函数式的固定步长模拟：服务器用它做权威计算，客户端用它做预测和回放。
// 不要在这里引入随机数、时钟或渲染相关的东西。
import { spawnPoint } from '../world/island.ts';
import { solidsNear, turnstiles } from '../world/map.ts';
import { probe } from '../world/solid.ts';
import { terrainHeight, WATER, environmentAt } from '../world/terrain.ts';

export const TICK = 60;
export const DT = 1 / TICK;

// 标注 [原版] 的数值取自 Big Walk 本地安装的参数；其余是为贴近观感自行设定的。
export const RADIUS = 0.25;    // [原版]
export const STAND_H = 1.5;    // [原版] 站、蹲、坐时的碰撞体高度
export const CROUCH_H = 1.15;  // [原版]
export const SIT_H = 1.05;     // [原版]

const WALK = 2, RUN = 3.5;                    // [原版]
const CROUCH_WALK = 1, CROUCH_RUN = 2.5;      // [原版]
const SWIM_SPEED = 1.75;                      // [原版] 游泳时奔跑键无效
const GRAVITY = 9.81, JUMP_V = 4.5;           // [原版] 跳高约 1.03m
export const DAZE_FALL = 4;
export const DAZE_TIME = 2.75;        // [原版] 摔落超过 4m 会晕坐 2.75 秒
const SEA_SHALLOW = -4, SEA_LIMIT = -5;       // [原版] 海床深 4m 起游不动，5m 处为边界
const GROUND_ACCEL = 24, AIR_ACCEL = 14;
const MAX_FALL = 30;
const FLOAT_DEPTH = 0.95;      // 游泳时脚底在水面下多深
const STEP = 0.3;              // 可直接迈上的高度
const HEAD_STEP = 0.3;         // 踩到别人头顶的容差
const HEAD_REACH = 0.36;       // 两人中心水平距离小于此值才算踩住
const COYOTE = 0.1, JUMP_BUFFER = 0.12;
const LIFT_RATE = 5;
const MAX_SLOPE = 1.2;         // 坡度（高/长）超过此值就走不上去，会往下滑
const SLIDE_SPEED = 3;
const STANCE_RATE = 4;         // 身高变化 m/s
const PUSH_SPEED = 1.5;        // 玩家互相挤开的速度；小于步行速度，因此不会被人堵死

/** [原版] 眼睛离脚底的高度：站 1.35、蹲 0.92、坐 0.84 */
export const eyeHeight = (h: number) => (h > CROUCH_H
  ? 1.35 - 0.43 * (STAND_H - h) / (STAND_H - CROUCH_H)
  : 0.92 - 0.08 * (CROUCH_H - h) / (CROUCH_H - SIT_H));

export const isSwimming = (s: { y: number; grounded: boolean }) => s.grounded && s.y < WATER - FLOAT_DEPTH + 0.1;

export const Btn = {
  Run: 1, Jump: 2, Crouch: 4, Sit: 8,
  Use: 16,      // 伸左手：指向；有目标时抓取
  RaiseL: 32,
  Drop: 64,     // 伸右手：指向；手里有东西时松开/投掷
  RaiseR: 128,
} as const;

export interface Command { seq: number; buttons: number; mx: number; mz: number; yaw: number; pitch: number }

export interface PlayerState {
  id: number;
  x: number; y: number; z: number;    // 脚底中心
  vx: number; vy: number; vz: number;
  h: number;                          // 当前身高
  grounded: boolean;
  ride: number;                       // 正踩着哪位玩家（0 = 无）
  held: number;                       // 正被哪位玩家抱着（0 = 无）
  holding: number;                    // 抱着的玩家 id，或负的物品 id（0 = 空手）
  lift: number;                       // 搬运姿势：0 胸前，1 举过头顶
  airTop: number;                     // 本次离地后的最高点，用于判断摔落
  daze: number;                       // 还要晕多久（秒）
  coyote: number; jumpBuf: number; jumpHeld: boolean;
}

/** 别的玩家在碰撞中只需要这些信息。 */
export interface Body { id: number; x: number; y: number; z: number; h: number; ride: number; held: number; lift: number }

export function createState(id: number): PlayerState {
  const at = spawnPoint(id);
  return { id, ...at, airTop: at.y, daze: 0, vx: 0, vy: 0, vz: 0, h: STAND_H, grounded: true, ride: 0, held: 0, holding: 0, lift: 0, coyote: 0, jumpBuf: 0, jumpHeld: false };
}

/** a 是否（直接或间接）踩在 b 上或被 b 抱着。 */
export function isAbove(a: Body, b: number, others: Map<number, Body>) {
  let ride = a.held || a.ride;
  for (let i = 0; ride && i < 16; i++) {
    if (ride === b) return true;
    const next = others.get(ride);
    ride = next ? next.held || next.ride : 0;
  }
  return false;
}

/** 水平移动并从障碍物中推出。 */
export function slide(s: PlayerState, dx: number, dz: number) {
  s.x += dx; s.z += dz;
  for (let pass = 0; pass < 3; pass++) {
    let hit = false;
    for (const o of solidsNear(s.x, s.z)) {
      if (s.y + s.h <= o.y0 + 0.001 || s.y >= o.y1 - 0.001) continue;
      const c = probe(o, s.x, s.z);
      if (c.dist >= RADIUS || s.y >= c.top - STEP) continue;
      const push = RADIUS - c.dist;
      s.x += c.nx * push; s.z += c.nz * push;
      const vn = s.vx * c.nx + s.vz * c.nz;
      if (vn < 0) { s.vx -= c.nx * vn; s.vz -= c.nz * vn; }
      hit = true;
    }
    if (!hit) return;
  }
}

/** 头顶上方最低的天花板。 */
export function ceiling(s: PlayerState) {
  let y = Infinity;
  for (const o of solidsNear(s.x, s.z)) {
    if (o.y0 >= s.y + s.h - 0.05 && o.y0 < y && probe(o, s.x, s.z).dist < RADIUS - 0.02) y = o.y0;
  }
  return y;
}

/** 转门里靠右走：前进时把人横向带到中轴右侧，绕过中轴，进出的人也就各走一边。 */
function turnstileLane(s: PlayerState) {
  const speed = Math.abs(s.vz);
  if (speed < 0.2) return 0;
  const t = turnstiles.find((t) => Math.abs(s.x - t.x) <= t.hx + 0.2 && Math.abs(s.z - t.z) <= t.hz + 0.6 && s.y <= t.top);
  if (!t) return 0;
  const ahead = (t.z - s.z) * Math.sign(s.vz); // 已经绕过中轴就不再带
  const off = t.x - Math.sign(s.vz) * 0.5 - s.x, most = ahead > -0.3 ? speed * 0.9 * DT : 0;
  return Math.max(-most, Math.min(most, off));
}

/** 某处的上坡方向；坡不陡或在水下时返回 null。 */
function steepAt(x: number, z: number) {
  const e = 0.25, gx = (terrainHeight(x + e, z) - terrainHeight(x - e, z)) / (2 * e), gz = (terrainHeight(x, z + e) - terrainHeight(x, z - e)) / (2 * e);
  const g = Math.hypot(gx, gz);
  return g > MAX_SLOPE && terrainHeight(x, z) > WATER - 0.5 ? { x: gx / g, z: gz / g } : null;
}

export function stepPlayer(s: PlayerState, cmd: Command, others: Map<number, Body>) {
  s.daze = Math.max(0, s.daze - DT);
  if (s.daze) cmd = { ...cmd, mx: 0, mz: 0, buttons: Btn.Sit };
  const has = (b: number) => (cmd.buttons & b) !== 0, swimming = isSwimming(s);

  const up = s.holding && has(Btn.RaiseL | Btn.RaiseR) ? 1 : 0;
  s.lift += Math.max(-LIFT_RATE * DT, Math.min(LIFT_RATE * DT, up - s.lift));

  // 被抱着：位置由搬运者决定（见服务器 placeCarried），自己只能转头、挥手、改变姿势
  if (s.held) {
    s.h += Math.max(-STANCE_RATE * DT, Math.min(STANCE_RATE * DT, (has(Btn.Crouch | Btn.Sit) ? CROUCH_H : STAND_H) - s.h));
    s.airTop = s.y;
    s.vx = s.vy = s.vz = 0; s.grounded = false; s.ride = 0; s.coyote = 0; s.jumpBuf = 0;
    s.jumpHeld = has(Btn.Jump);
    return;
  }

  // 姿态
  const moving = cmd.mx !== 0 || cmd.mz !== 0;
  const sit = has(Btn.Sit) && !moving;
  const target = swimming ? STAND_H : sit ? SIT_H : has(Btn.Crouch) ? CROUCH_H : STAND_H;
  if (target < s.h) s.h = Math.max(target, s.h - STANCE_RATE * DT);
  else if (target > s.h) s.h = Math.max(s.h, Math.min(target, s.h + STANCE_RATE * DT, ceiling(s) - s.y));

  // 水平速度
  let len = Math.hypot(cmd.mx, cmd.mz);
  if (len < 1) len = 1;
  const mx = cmd.mx / len, mz = cmd.mz / len;
  const run = has(Btn.Run), low = s.h < STAND_H - 0.18;
  const speed = swimming ? SWIM_SPEED : low ? (run ? CROUCH_RUN : CROUCH_WALK) : run ? RUN : WALK;
  const sin = Math.sin(cmd.yaw), cos = Math.cos(cmd.yaw);
  const ax = (mx * cos - mz * sin) * speed - s.vx, az = (-mx * sin - mz * cos) * speed - s.vz;
  const dv = Math.hypot(ax, az), maxDv = (s.grounded ? GROUND_ACCEL : AIR_ACCEL) * DT;
  const k = dv > maxDv ? maxDv / dv : 1;
  s.vx += ax * k; s.vz += az * k;

  // 跳跃（带土狼时间与输入缓冲）
  const jump = has(Btn.Jump);
  s.jumpBuf = jump && !s.jumpHeld ? JUMP_BUFFER : Math.max(0, s.jumpBuf - DT);
  s.jumpHeld = jump;
  const sliding = s.grounded && !s.ride && s.y - terrainHeight(s.x, s.z) < 0.02 ? steepAt(s.x, s.z) : null; // 站在陡坡上：起不了跳
  s.coyote = s.grounded && !swimming && !sliding ? COYOTE : Math.max(0, s.coyote - DT);
  if (s.jumpBuf > 0 && s.coyote > 0) {
    s.vy = JUMP_V; s.jumpBuf = 0; s.coyote = 0; s.grounded = false; s.ride = 0;
  }

  // 海床越深越游不出去
  const seabed = terrainHeight(s.x, s.z);
  if (seabed < SEA_SHALLOW && terrainHeight(s.x + s.vx * DT, s.z + s.vz * DT) < seabed) {
    const f = Math.max(0, (seabed - SEA_LIMIT) / (SEA_SHALLOW - SEA_LIMIT));
    s.vx *= f; s.vz *= f;
  }
  // 陡坡上不去，只能沿着它横着走；跳起来也不能借此往上蹭
  const nx = s.x + s.vx * DT, nz = s.z + s.vz * DT, wall = terrainHeight(nx, nz) > s.y ? steepAt(nx, nz) : null;
  if (wall) {
    const up = s.vx * wall.x + s.vz * wall.z;
    if (up > 0) { s.vx -= up * wall.x; s.vz -= up * wall.z; }
  }
  const down = sliding ? SLIDE_SPEED * DT : 0;
  slide(s, s.vx * DT + turnstileLane(s) - (sliding?.x ?? 0) * down, s.vz * DT - (sliding?.z ?? 0) * down);
  const { x: center, edge } = environmentAt(s.x);
  s.x = Math.max(center - edge, Math.min(center + edge, s.x)); s.z = Math.max(-edge, Math.min(edge, s.z));

  // 与其他玩家互相挤开（同一摞里的人不互相推）
  for (const o of others.values()) {
    if (o.id === s.id || o.held || s.y >= o.y + o.h - HEAD_STEP || s.y + s.h <= o.y + 0.05) continue;
    if (o.y > s.y + 0.35) continue; // 有人正往我头上跳：我站稳，由对方让位
    if (isAbove(o, s.id, others) || isAbove(s, o.id, others)) continue;
    let dx = s.x - o.x, dz = s.z - o.z, d = Math.hypot(dx, dz);
    if (d >= RADIUS * 2) continue;
    const gap = RADIUS * 2 - d;
    if (d < 1e-3) { dx = s.id < o.id ? 1 : -1; dz = 0; d = 1; } // 完全重合：随便选个方向
    const push = Math.min(gap, PUSH_SPEED * DT) / d;
    slide(s, dx * push, dz * push);
  }

  // 垂直方向
  const wasGrounded = s.grounded, prevY = s.y;
  s.vy = Math.max(-MAX_FALL, s.vy - GRAVITY * DT);
  let y = prevY + s.vy * DT;
  if (s.vy > 0) {
    const roof = ceiling(s);
    if (y + s.h > roof) { y = Math.max(prevY, roof - s.h); s.vy = 0; }
  }
  s.grounded = false; s.ride = 0;
  if (s.vy <= 0) {
    let ground = terrainHeight(s.x, s.z), ride = 0;
    for (const o of solidsNear(s.x, s.z)) {
      if (o.y1 <= ground) continue;
      const c = probe(o, s.x, s.z);
      if (c.dist < RADIUS * 0.9 && c.top > ground && c.top <= prevY + STEP) ground = c.top;
    }
    for (const o of others.values()) {
      const top = o.y + o.h;
      if (o.id === s.id || top <= ground || prevY < top - HEAD_STEP) continue;
      if (Math.hypot(s.x - o.x, s.z - o.z) < HEAD_REACH && !isAbove(o, s.id, others)) { ground = top; ride = o.id; }
    }
    if (ground < WATER - FLOAT_DEPTH) { ground = WATER - FLOAT_DEPTH; ride = 0; } // 浮在水面
    // 走下坡或小台阶时贴地，而不是腾空
    if (y <= ground || (wasGrounded && prevY - ground <= (sliding ? 0.5 : STEP))) {
      y = ground; s.vy = 0; s.grounded = true; s.ride = ride;
      if (s.airTop - y > DAZE_FALL && ground > WATER - 0.3) s.daze = DAZE_TIME;
    }
  }
  s.y = y;
  s.airTop = s.grounded ? y : Math.max(s.airTop, y);
}

/** 某玩家移动后，带着踩在其头上的人一起走。只在服务器上执行。 */
export function carryRiders(carrier: PlayerState, dx: number, dy: number, dz: number, all: Map<number, PlayerState>, depth = 0) {
  if (depth > 12 || (!dx && !dy && !dz)) return;
  for (const r of all.values()) {
    if (r.ride !== carrier.id || r === carrier) continue;
    const { x, y, z } = r;
    slide(r, dx, dz);
    r.airTop += dy;
    r.y += dy > 0 ? Math.max(0, Math.min(dy, ceiling(r) - r.y - r.h)) : dy;
    carryRiders(r, r.x - x, r.y - y, r.z - z, all, depth + 1);
  }
}

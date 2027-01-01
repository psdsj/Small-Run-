// 角色控制器。纯函数式的固定步长模拟：服务器用它做权威计算，客户端用它做预测和回放。
// 不要在这里引入随机数、时钟或渲染相关的东西。
import { spawnPoint } from '../world/island.ts';
import { propSpawns, rivets, shutGates, solidsNear } from '../world/map.ts';
import { hangPoint, pickRivet } from './rivet.ts';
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
const FLY_SPEED = 10, FLY_FAST = 30;         // 飞行，按住奔跑键用后一个
const FLOAT_DEPTH = 0.95;      // 游泳时脚底在水面下多深
const STEP = 0.3;              // 可直接迈上的高度
const RAIL_STEP = 0.05;        // 护栏不算台阶，只留一点余量，站在上面随板升高时不会陷进去
const HEAD_STEP = 0.3;         // 踩到别人头顶的容差
const HEAD_REACH = 0.36;       // 两人中心水平距离小于此值才算踩住
const COYOTE = 0.1, JUMP_BUFFER = 0.12;
const LIFT_RATE = 5;
const MAX_SLOPE = 1.2;         // 坡度（高/长）超过此值就走不上去，会往下滑
const SLIDE_SPEED = 3;
const STANCE_RATE = 4;         // 身高变化 m/s
const HANG_SPEED = 7;          // 抓住铆钉后身体荡过去的速度
const PUSH_SPEED = 1.5;        // 玩家互相挤开的速度；小于步行速度，因此不会被人堵死
const PROP_TOP = 0.1;          // 脚底不低于物品顶面这么多，才算在它上面；走路碰到小件是踢开，不会迈上去
const TOOL_REACH = 0.52;       // 小件捧在身前多远
const BALL_GIVE = 0.2;         // 抱着的球顶到墙时可以往怀里压多少
const PROP_FOOTING = 0.8;      // 离物品中心不超过半径的这个比例才站得住，再偏就滑下来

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
  Fly: 256,     // 飞行中（按 F 切换，按键里一直带着）。现在只有 DEV_TOOLS 时服务器才认，见 protocol.ts 的 unpackCommand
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
  hang: number;                       // 挂在第几个铆钉上，从 1 开始（0 = 没有）
  useHeld: boolean;
}

/** 别的玩家在碰撞中只需要这些信息。 */
export interface Body { id: number; x: number; y: number; z: number; h: number; ride: number; held: number; lift: number }

/** 物品在碰撞中的样子：一律是球。 */
export interface PropCollider { id: number; x: number; y: number; z: number; r: number; holder: number }

/** 人与物品的接触：重叠多深，以及从人指向物品的法线。头顶是圆的，落在上面的东西会滚下去。没碰到或站在它上面时返回 null。 */
export function touchProp(p: { x: number; y: number; z: number; h: number }, b: PropCollider) {
  if (p.y >= b.y + b.r - PROP_TOP) return null;
  const dx = b.x - p.x, dz = b.z - p.z, dy = Math.max(0, b.y - (p.y + p.h - RADIUS)), below = Math.max(0, p.y - b.y);
  const d = Math.hypot(dx, dy, dz), gap = RADIUS + Math.sqrt(b.r * b.r - below * below) - d;
  if (gap <= 0) return null;
  return d > 1e-3 ? { gap, nx: dx / d, ny: dy / d, nz: dz / d } : { gap, nx: 1, ny: 0, nz: 0 };
}

/**
 * 物品往某个方向是否推不动：后面顶着墙、人，或另一件推不动的物品。
 * 只看位置、不看速度：客户端拿到的物品位置是旧的，推得动的一律不挡人，踢球时才不会被拉扯。
 */
function wedged(b: PropCollider, nx: number, nz: number, self: number, others: Map<number, Body>, props: readonly PropCollider[], depth = 0): boolean {
  const reach = 0.05;
  let x = b.x + nx * reach, z = b.z + nz * reach;
  for (let pass = 0; pass < 2; pass++) for (const list of [solidsNear(x, z), shutGates()]) for (const o of list) {
    if (b.y <= o.y0 || b.y >= o.y1) continue;
    const c = probe(o, x, z), push = b.r - c.dist;
    if (push > 0 && b.y < c.top) { x += c.nx * push; z += c.nz * push; }
  }
  if ((x - b.x) * nx + (z - b.z) * nz < reach * 0.3) return true; // 能顺着墙滑开的不算
  const ahead = (o: { x: number; z: number }) => (o.x - b.x) * nx + (o.z - b.z) * nz > 0.7 * Math.hypot(o.x - b.x, o.z - b.z);
  const moved = { ...b, x, z };
  for (const o of others.values()) if (o.id !== self && o.id !== b.holder && ahead(o) && touchProp(o, moved)) return true;
  if (depth < 3) for (const o of props) {
    if (o === b || o.holder || !ahead(o) || Math.hypot(o.x - x, o.y - b.y, o.z - z) >= o.r + b.r) continue;
    if (wedged(o, nx, nz, self, others, props, depth + 1)) return true;
  }
  return false;
}

export function createState(id: number): PlayerState {
  const at = spawnPoint(id);
  return { id, ...at, airTop: at.y, daze: 0, vx: 0, vy: 0, vz: 0, h: STAND_H, grounded: true, ride: 0, held: 0, holding: 0, lift: 0, coyote: 0, jumpBuf: 0, jumpHeld: false, hang: 0, useHeld: false };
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
    for (const list of [solidsNear(s.x, s.z), shutGates()]) for (const o of list) {
      if (s.y + s.h <= o.y0 + 0.001 || s.y >= o.y1 - 0.001) continue;
      const c = probe(o, s.x, s.z);
      if (c.dist >= RADIUS || s.y >= c.top - (o.rail ? RAIL_STEP : STEP)) continue;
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

interface Holder { x: number; y: number; z: number; h: number; yaw: number; lift: number }

/**
 * 被搬运者的位置：r 为物品半径时返回物品中心；r 为 0 时返回被抱玩家的脚底。
 * 物品可在身前（lift 0）和头顶（lift 1）之间切换；玩家和原版一样始终举在头顶。
 * tool：球以外的小件，捧得比球高、比球远，平视时也看得见。
 */
export function carryPoint(c: Holder, r: number, tool = false) {
  if (!r) return { x: c.x, y: c.y + c.h + 0.05, z: c.z };
  if (tool) {
    const f = TOOL_REACH * (1 - c.lift), low = eyeHeight(c.h) - 0.32, high = c.h + 0.3;
    return { x: c.x - Math.sin(c.yaw) * f, y: c.y + low + (high - low) * c.lift, z: c.z - Math.cos(c.yaw) * f };
  }
  const front = (0.27 + r) * (1 - c.lift), low = c.h * 0.5, high = c.h + r + 0.04;
  return { x: c.x - Math.sin(c.yaw) * front, y: c.y + low + (high - low) * c.lift, z: c.z - Math.cos(c.yaw) * front };
}

/** 抱着的东西占据的空间：物品是球，队友是头顶上的圆柱。空手为 null。give：碰到墙时可以往怀里收多少，收完才挡住人。 */
function loadOf(s: PlayerState, yaw: number, others: Map<number, Body>) {
  if (s.holding > 0) {
    const o = others.get(s.holding);
    if (!o) return null;
    const at = carryPoint({ ...s, yaw }, 0);
    return { x: at.x, z: at.z, r: RADIUS, mid: null, y0: at.y, y1: at.y + o.h, give: 0 };
  }
  if (!s.holding) return null;
  const { r, kind } = propSpawns[-s.holding - 1], tool = kind !== 'ball', at = carryPoint({ ...s, yaw }, r, tool);
  return { x: at.x, z: at.z, r, mid: at.y, y0: at.y - r, y1: at.y + r, give: (tool ? TOOL_REACH : BALL_GIVE) * (1 - s.lift) };
}

/** 抱着的东西嵌进墙、门或门楣多深（水平方向），以及退出来的方向。没碰到时 depth 为 0。 */
function loadHit(s: PlayerState, yaw: number, others: Map<number, Body>) {
  const l = loadOf(s, yaw, others), hit = { depth: 0, nx: 0, nz: 0 };
  if (!l) return hit;
  for (const list of [solidsNear(l.x, l.z), shutGates()]) for (const o of list) {
    if (l.y1 <= o.y0 + 0.001 || l.y0 >= o.y1 - 0.001) continue;
    const c = probe(o, l.x, l.z);
    // 比中心矮的不算：抱着大球照样能上台阶，球会被抬起来
    if ((l.mid ?? l.y0 + STEP) >= c.top) continue;
    const under = l.mid === null ? 0 : Math.max(0, o.y0 - l.mid);
    const depth = Math.sqrt(Math.max(0, l.r * l.r - under * under)) - c.dist - l.give;
    if (depth > hit.depth) { hit.depth = depth; hit.nx = c.nx; hit.nz = c.nz; }
  }
  return hit;
}

/** 抱着的东西离上方最近的天花板还有多远。 */
function loadHeadroom(s: PlayerState, yaw: number, others: Map<number, Body>) {
  const l = loadOf(s, yaw, others);
  let room = Infinity;
  if (l) for (const o of solidsNear(l.x, l.z)) {
    if (o.y0 >= l.y1 - 0.05 && o.y0 - l.y1 < room && probe(o, l.x, l.z).dist < l.r - 0.02) room = o.y0 - l.y1;
  }
  return Math.max(0, room);
}

/** 某处的上坡方向；坡不陡或在水下时返回 null。 */
function steepAt(x: number, z: number) {
  const e = 0.25, gx = (terrainHeight(x + e, z) - terrainHeight(x - e, z)) / (2 * e), gz = (terrainHeight(x, z + e) - terrainHeight(x, z - e)) / (2 * e);
  const g = Math.hypot(gx, gz);
  return g > MAX_SLOPE && terrainHeight(x, z) > WATER - 0.5 ? { x: gx / g, z: gz / g } : null;
}

export function stepPlayer(s: PlayerState, cmd: Command, others: Map<number, Body>, props: readonly PropCollider[] = []) {
  s.daze = Math.max(0, s.daze - DT);
  if (s.daze) cmd = { ...cmd, mx: 0, mz: 0, buttons: Btn.Sit };
  const has = (b: number) => (cmd.buttons & b) !== 0, swimming = isSwimming(s), fly = has(Btn.Fly);

  const up = s.holding && has(Btn.RaiseL | Btn.RaiseR) ? 1 : 0;
  const lift = s.lift, stuck = loadHit(s, cmd.yaw, others).depth;
  s.lift += Math.max(-LIFT_RATE * DT, Math.min(LIFT_RATE * DT, up - s.lift));
  if (s.lift > lift && loadHit(s, cmd.yaw, others).depth > stuck + 1e-6) s.lift = lift; // 站在门楣底下举不起来

  const use = has(Btn.Use), grabs = use && !s.useHeld;
  s.useHeld = use;

  // 被抱着：位置由搬运者决定（见服务器 placeCarried），自己只能转头、挥手、改变姿势
  if (s.held) {
    s.h += Math.max(-STANCE_RATE * DT, Math.min(STANCE_RATE * DT, (has(Btn.Crouch | Btn.Sit) ? CROUCH_H : STAND_H) - s.h));
    s.airTop = s.y;
    s.vx = s.vy = s.vz = 0; s.grounded = false; s.ride = 0; s.coyote = 0; s.jumpBuf = 0;
    s.jumpHeld = has(Btn.Jump); s.hang = 0;
    return;
  }

  // 姿态
  const moving = cmd.mx !== 0 || cmd.mz !== 0;
  const sit = has(Btn.Sit) && !moving;
  const target = swimming || fly ? STAND_H : sit ? SIT_H : has(Btn.Crouch) ? CROUCH_H : STAND_H;
  if (target < s.h) s.h = Math.max(target, s.h - STANCE_RATE * DT);
  else if (target > s.h) s.h = Math.max(s.h, Math.min(target, s.h + STANCE_RATE * DT, ceiling(s) - s.y, s.h + loadHeadroom(s, cmd.yaw, others)));

  // 铆钉：空手抓住就挂着不动，跳跃松手跳开，蹲下松手落下
  if (!s.hang && grabs && !s.holding && !s.daze) s.hang = pickRivet({ x: s.x, y: s.y + eyeHeight(s.h), z: s.z }, cmd.yaw, cmd.pitch) + 1;
  if (s.hang) {
    const leap = has(Btn.Jump) && !s.jumpHeld;
    if (leap) s.coyote = COYOTE * 2; // 借下面的跳跃起跳
    if (leap || has(Btn.Crouch) || s.daze) { s.hang = 0; s.grounded = false; } else {
      const to = hangPoint(rivets[s.hang - 1]), dx = to.x - s.x, dy = to.y - s.y, dz = to.z - s.z, k = Math.min(1, HANG_SPEED * DT / Math.max(1e-6, Math.hypot(dx, dy, dz)));
      s.vx = s.vy = s.vz = 0; s.grounded = false; s.ride = 0; s.coyote = s.jumpBuf = 0; s.jumpHeld = has(Btn.Jump);
      s.y += dy > 0 ? Math.max(0, Math.min(dy * k, ceiling(s) - s.h - s.y)) : dy * k;
      slide(s, dx * k, dz * k);
      s.airTop = s.y;
      return;
    }
  }

  // 水平速度
  let len = Math.hypot(cmd.mx, cmd.mz);
  if (len < 1) len = 1;
  const mx = cmd.mx / len, mz = cmd.mz / len;
  const run = has(Btn.Run), low = s.h < STAND_H - 0.18;
  const speed = fly ? (run ? FLY_FAST : FLY_SPEED) : swimming ? SWIM_SPEED : low ? (run ? CROUCH_RUN : CROUCH_WALK) : run ? RUN : WALK;
  const sin = Math.sin(cmd.yaw), cos = Math.cos(cmd.yaw);
  // 飞行：前后沿视线方向，跳是升、蹲是降，松开就悬停。墙、地面和天花板照样挡人
  const ahead = fly ? Math.cos(cmd.pitch) : 1;
  if (fly) s.vy = (mz * Math.sin(cmd.pitch) + (has(Btn.Jump) ? 1 : 0) - (has(Btn.Crouch) ? 1 : 0)) * speed;
  const ax = (mx * cos - mz * sin * ahead) * speed - s.vx, az = (-mx * sin - mz * cos * ahead) * speed - s.vz;
  const dv = Math.hypot(ax, az), maxDv = fly ? Infinity : (s.grounded ? GROUND_ACCEL : AIR_ACCEL) * DT; // 飞行不带惯性，升降也是，松手就停
  const k = dv > maxDv ? maxDv / dv : 1;
  s.vx += ax * k; s.vz += az * k;

  // 跳跃（带土狼时间与输入缓冲）
  const jump = has(Btn.Jump) && !fly;
  s.jumpBuf = jump && !s.jumpHeld ? JUMP_BUFFER : Math.max(0, s.jumpBuf - DT);
  s.jumpHeld = jump;
  const sliding = s.grounded && !s.ride && s.y - terrainHeight(s.x, s.z) < 0.02 ? steepAt(s.x, s.z) : null; // 站在陡坡上：起不了跳
  s.coyote = s.grounded && !swimming && !sliding ? COYOTE : Math.max(0, s.coyote - DT);
  if (s.jumpBuf > 0 && s.coyote > 0) {
    s.vy = JUMP_V; s.jumpBuf = 0; s.coyote = 0; s.grounded = false; s.ride = 0;
  }

  // 海床越深越游不出去。只在浮在水里时算：站在深水上方的吊桥或码头上，脚下不是海床，照样能走
  const seabed = terrainHeight(s.x, s.z);
  if (swimming && !fly && seabed < SEA_SHALLOW && terrainHeight(s.x + s.vx * DT, s.z + s.vz * DT) < seabed) {
    const f = Math.max(0, (seabed - SEA_LIMIT) / (SEA_SHALLOW - SEA_LIMIT));
    s.vx *= f; s.vz *= f;
  }
  // 陡坡上不去，只能沿着它横着走；跳起来也不能借此往上蹭
  const nx = s.x + s.vx * DT, nz = s.z + s.vz * DT, wall = terrainHeight(nx, nz) > s.y ? steepAt(nx, nz) : null;
  if (wall) {
    const up = s.vx * wall.x + s.vz * wall.z;
    if (up > 0) { s.vx -= up * wall.x; s.vz -= up * wall.z; }
  }
  const down = sliding ? SLIDE_SPEED * DT : 0, jammed = loadHit(s, cmd.yaw, others).depth;
  slide(s, s.vx * DT - (sliding?.x ?? 0) * down, s.vz * DT - (sliding?.z ?? 0) * down);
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

  // 物品：推得动的由服务器踢开（见 server/props.ts），推不动的挡住人；别人手里的慢慢把人挤开
  for (const b of props) {
    if (b.holder === s.id) continue;
    const c = touchProp(s, b);
    if (!c || c.ny) continue;
    if (b.holder) {
      if (isAbove(s, b.holder, others)) continue; // 踩在他头上的人不会被他举起的东西挤下去
      const push = Math.min(c.gap, PUSH_SPEED * DT);
      slide(s, -c.nx * push, -c.nz * push);
    } else if (wedged(b, c.nx, c.nz, s.id, others, props)) {
      const push = Math.min(c.gap, 0.1), vn = s.vx * c.nx + s.vz * c.nz;
      if (vn > 0) { s.vx -= c.nx * vn; s.vz -= c.nz * vn; }
      slide(s, -c.nx * push, -c.nz * push);
    }
  }

  // 抱着的东西顶到墙或门楣，人也过不去。只挡住“嵌得更深”的移动：转身或门关上时已经嵌进去的，照样能走出来
  for (let pass = 0; pass < 3; pass++) {
    const c = loadHit(s, cmd.yaw, others), push = c.depth - jammed;
    if (push <= 1e-9) break;
    const vn = s.vx * c.nx + s.vz * c.nz;
    if (vn < 0) { s.vx -= c.nx * vn; s.vz -= c.nz * vn; }
    slide(s, c.nx * push, c.nz * push);
  }

  // 垂直方向
  const wasGrounded = s.grounded, prevY = s.y;
  if (fly) s.airTop = prevY; // 飞着落地不算摔；半空中停飞，从那里算起
  else s.vy = Math.max(-MAX_FALL, s.vy - GRAVITY * DT);
  let y = prevY + s.vy * DT;
  if (s.vy > 0) {
    const top = Math.min(ceiling(s) - s.h, s.y + loadHeadroom(s, cmd.yaw, others));
    if (y > top) { y = Math.max(prevY, top); s.vy = 0; }
  }
  s.grounded = false; s.ride = 0;
  if (s.vy <= 0) {
    let ground = terrainHeight(s.x, s.z), ride = 0;
    for (const o of solidsNear(s.x, s.z)) {
      if (o.y1 <= ground) continue;
      const c = probe(o, s.x, s.z);
      if (c.dist < RADIUS * 0.9 && c.top > ground && c.top <= prevY + (o.rail ? RAIL_STEP : STEP)) ground = c.top;
    }
    for (const o of others.values()) {
      const top = o.y + o.h;
      if (o.id === s.id || top <= ground || prevY < top - HEAD_STEP) continue;
      if (Math.hypot(s.x - o.x, s.z - o.z) < HEAD_REACH && !isAbove(o, s.id, others)) { ground = top; ride = o.id; }
    }
    for (const b of props) {
      const top = b.y + b.r;
      if (b.holder || top <= ground || prevY < top - PROP_TOP) continue;
      if (Math.hypot(s.x - b.x, s.z - b.z) < b.r * PROP_FOOTING) { ground = top; ride = 0; }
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

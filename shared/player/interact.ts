// 抓取与搬运的几何规则。服务器据此判定，客户端据此画准星提示和手中的物体。
import { inZone } from '../levels/level.ts';
import { puzzleRooms, turnstiles, wallBetween } from '../world/map.ts';
import { CROUCH_H, eyeHeight, type PlayerState } from './sim.ts';

const REACH = 1.5, REACH_UP = 1; // [原版] 从眼睛到目标表面；越往上看够得越近
const AIM_SLACK = 0.22;         // 准星允许偏离目标表面的距离

/** level 里物品的初始定义；id 在线上用负数表示，以便和玩家 id 共用一个"目标"字段。 */
export interface PropBody { id: number; x: number; y: number; z: number; r: number }
interface Holder { x: number; y: number; z: number; h: number; yaw: number; lift: number }

export const lookDir = (yaw: number, pitch: number) =>
  ({ x: -Math.sin(yaw) * Math.cos(pitch), y: Math.sin(pitch), z: -Math.cos(yaw) * Math.cos(pitch) });

/**
 * 被搬运者的位置：r 为物品半径时返回物品中心；r 为 0 时返回被抱玩家的脚底。
 * 物品可在身前（lift 0）和头顶（lift 1）之间切换；玩家和原版一样始终举在头顶。
 * tool：球以外的小件，捧得比球高、比球远，平视时也看得见。
 */
export function carryPoint(c: Holder, r: number, tool = false) {
  if (!r) return { x: c.x, y: c.y + c.h + 0.05, z: c.z };
  if (tool) {
    const f = 0.52 * (1 - c.lift), low = eyeHeight(c.h) - 0.32, high = c.h + 0.3;
    return { x: c.x - Math.sin(c.yaw) * f, y: c.y + low + (high - low) * c.lift, z: c.z - Math.cos(c.yaw) * f };
  }
  const front = (0.27 + r) * (1 - c.lift), low = c.h * 0.5, high = c.h + r + 0.04;
  return { x: c.x - Math.sin(c.yaw) * front, y: c.y + low + (high - low) * c.lift, z: c.z - Math.cos(c.yaw) * front };
}

/** 准星指着的可抓目标：正数是玩家 id，负数是物品 id，0 表示没有。 */
export function pickTarget(
  me: { id: number; x: number; y: number; z: number; h: number }, yaw: number, pitch: number,
  players: Iterable<Pick<PlayerState, 'id' | 'x' | 'y' | 'z' | 'h' | 'held'>>, props: Iterable<PropBody & { holder: number }>,
) {
  const d = lookDir(yaw, pitch), ey = me.y + eyeHeight(me.h);
  const reach = REACH + (REACH_UP - REACH) * Math.max(0, d.y);
  let best = 0, bestScore = Infinity;
  const consider = (id: number, x: number, y: number, z: number, r: number) => {
    const dx = x - me.x, dy = y - ey, dz = z - me.z, dist = Math.hypot(dx, dy, dz);
    const along = dx * d.x + dy * d.y + dz * d.z;
    if (dist - r > reach || along < 0) return;
    const off = Math.sqrt(Math.max(0, dist * dist - along * along)) - r;
    const score = Math.max(0, off) * 4 + dist;
    if (off < AIM_SLACK && score < bestScore && !wallBetween(me.x, ey, me.z, x, y, z)) { best = id; bestScore = score; }
  };
  // 别人手里的也算：可以抢
  for (const b of props) if (b.holder !== me.id) consider(-b.id, b.x, b.y, b.z, b.r);
  for (const p of players) {
    if (p.id === me.id || p.held === me.id) continue;
    for (let y = 0.3; y < Math.max(p.h, CROUCH_H); y += 0.35) consider(p.id, p.x, p.y + y, p.z, 0.25);
  }
  return best;
}

/** 准星正对着、伸手够得着的转门的序号，没有则为 -1。只能从门的前后两面操作。 */
export function pickTurnstile(me: { x: number; y: number; z: number; h: number }, yaw: number, pitch: number) {
  const d = lookDir(yaw, pitch), ey = me.y + eyeHeight(me.h);
  return turnstiles.findIndex((t) => {
    const side = Math.sign(me.z - t.z), face = t.z + side * t.hz, far = (face - me.z) / d.z;
    if ((me.z - face) * side < 0 || d.z * side >= 0 || far > REACH) return false;
    const x = me.x + d.x * far, y = ey + d.y * far;
    return Math.abs(x - t.x) < t.hx && y > t.y && y < t.top;
  });
}

/** 视线从某一点旁边多远处经过；太远、在身后或隔着墙则为无穷大。用来判断准星有没有对准墙上的机关。 */
export function aimOff(me: { x: number; y: number; z: number; h: number }, yaw: number, pitch: number, p: { x: number; y: number; z: number }) {
  const ey = me.y + eyeHeight(me.h), d = lookDir(yaw, pitch), x = p.x - me.x, y = p.y - ey, z = p.z - me.z;
  const along = x * d.x + y * d.y + z * d.z, dist = Math.hypot(x, y, z);
  return along < 0 || dist > PANEL_REACH || wallBetween(me.x, ey, me.z, p.x, p.y, p.z) ? Infinity : Math.sqrt(Math.max(0, dist * dist - along * along));
}
const PANEL_REACH = 1.6;           // 从眼睛到按钮、槽
export const BUTTON_SLACK = 0.16;  // 准星允许偏离按钮中心的距离

/** 准星对着哪个解谜房的门按钮，没有则为 -1。只能在房间里面按。 */
export const pickDoorButton = (me: { x: number; y: number; z: number; h: number }, yaw: number, pitch: number) =>
  puzzleRooms.findIndex((r) => r.rooms.some((zone) => inZone(zone, me.x, me.y + 0.1, me.z)) && r.buttons.some((b) => aimOff(me, yaw, pitch, b) < BUTTON_SLACK));

const DEG = Math.PI / 180;
export const LONG_PRESS = 0.2;   // 丢弃键按得比这短只是放下
export const WINDUP = 1;         // [原版] 蓄力 1 秒封顶

export type Launch = 'throw' | 'lob' | 'kick';
/**
 * [原版] 三种出手方式。throw：举过头顶，沿视线抛出；kick：抱在身前长按，用脚踢出，平视时约 45° 飞起；
 * lob：腾不出脚时（坐着、空中、水里、被抱着）或轻放，从胸前送出并略微上抛。
 */
export function launchVelocity(how: Launch, power: number, yaw: number, pitch: number) {
  const down = -pitch / DEG; // 低头为正
  const offset = how === 'throw' ? 0
    : how === 'kick' ? 10 + 35 * Math.max(0, Math.min(1, (down + 47) / 47))
      : 25 * Math.max(0, Math.min(1, (down + 90) / 120));
  const d = lookDir(yaw, Math.min(88 * DEG, pitch + offset * DEG)), v = (how === 'kick' ? 12 : 9) * power;
  return { x: d.x * v, y: d.y * v, z: d.z * v };
}

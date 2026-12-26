// 颜料笔的规则：蘸哪一格颜料，涂到谁的哪个球上。服务器据此判定，客户端据此点亮准星。
import { inBooth, TRAY, WELL_R, WELLS } from '../world/dye-booth.ts';
import type { Look } from '../world/dyes.ts';
import { wallBetween } from '../world/map.ts';
import { lookDir } from './interact.ts';
import { CROUCH_H, eyeHeight, SIT_H, STAND_H } from './sim.ts';

const REACH = 1.6;       // 从眼睛到颜料或球的表面
const BODY_SLACK = 0.05; // 人会晃，准星允许偏离球面一点
const WELL_SLACK = 0.02;

interface Body { id: number; x: number; y: number; z: number; h: number; yaw: number }

/** 头、胸、臀的 [离脚底的高度, 前移, 半径]。取自 client/src/player/poses.ts 各姿势的平均位置，走动时的起伏忽略不计 */
const STANCES: [h: number, parts: [number, number][]][] = [
  [SIT_H, [[0.85, 0.12], [0.58, 0.02], [0.23, 0]]],
  [CROUCH_H, [[0.965, 0.17], [0.715, 0.03], [0.38, -0.03]]],
  [STAND_H, [[1.31, 0.02], [1.02, 0], [0.67, 0]]],
];
const RADII = [0.16, 0.126, 0.225];

/** 某人身上第 part 个球（0 头、1 胸、2 臀）的球心 */
export function ballAt(p: Omit<Body, 'id'>, part: number) {
  const i = p.h > CROUCH_H ? 1 : 0, [ha, a] = STANCES[i], [hb, b] = STANCES[i + 1], k = Math.max(0, Math.min(1, (p.h - ha) / (hb - ha)));
  const [up, front] = [0, 1].map((n) => a[part][n] + (b[part][n] - a[part][n]) * k);
  return { x: p.x - Math.sin(p.yaw) * front, y: p.y + up, z: p.z - Math.cos(p.yaw) * front };
}

/** 准星指着别人身上的哪个球 */
function pickBall<T extends Body>(me: Body, pitch: number, players: Iterable<T>) {
  const d = lookDir(me.yaw, pitch), ey = me.y + eyeHeight(me.h);
  let best: { player: T; part: number } | null = null, bestScore = Infinity;
  for (const player of players) if (player.id !== me.id) for (const [part, r] of RADII.entries()) {
    const at = ballAt(player, part), x = at.x - me.x, y = at.y - ey, z = at.z - me.z, along = x * d.x + y * d.y + z * d.z, dist = Math.hypot(x, y, z);
    const off = Math.sqrt(Math.max(0, dist * dist - along * along)) - r, score = along + Math.max(0, off) * 8;
    if (along < 0 || dist - r > REACH || off > BODY_SLACK || score >= bestScore || wallBetween(me.x, ey, me.z, at.x, at.y, at.z)) continue;
    best = { player, part }; bestScore = score;
  }
  return best;
}

/** 准星指着颜料盘的哪一格，返回颜料编号，0 = 没有 */
function pickWell(me: Body, pitch: number) {
  if (!inBooth(me)) return 0;
  const d = lookDir(me.yaw, pitch), c = Math.cos(TRAY.tilt), s = Math.sin(TRAY.tilt); // 斜面朝 (0, c, -s)，往上是 (0, s, c)
  const x = me.x - TRAY.x, y = me.y + eyeHeight(me.h) - TRAY.y, z = me.z - TRAY.z, above = y * c - z * s, toward = d.y * c - d.z * s, far = -above / toward;
  if (above <= 0 || toward >= 0 || far > REACH) return 0;
  const hx = x + d.x * far, up = (y + d.y * far) * s + (z + d.z * far) * c;
  return WELLS.findIndex((w) => Math.hypot(hx - w.x, up - w.up) < WELL_R + WELL_SLACK) + 1;
}

export type BrushUse = { dip: number } | { paint: number; part: number };
/** 拿着蘸了 dye 的笔按下左键会怎样：蘸颜料、给别人的球上色，或什么都不会发生（null）。颜色本来就一样的也算没有变化。 */
export function useBrush(me: Body, pitch: number, dye: number, players: Iterable<Body & { look: Look }>): BrushUse | null {
  const ball = pickBall(me, pitch, players);
  if (ball) return dye && ball.player.look[ball.part] !== dye ? { paint: ball.player.id, part: ball.part } : null; // 人挡在颜料盘前面时，够不着后面的颜料
  const dip = pickWell(me, pitch);
  return dip && dip !== dye ? { dip } : null;
}

// 铆钉：空手对准后按左键就吸附上去挂着，跳跃时松手跳开，可以在空中抓下一个。影响移动，所以两端都由 sim.ts 执行。
import { rivets, wallBetween } from '../world/map.ts';
import type { Rivet } from '../levels/level.ts';

const REACH = 1.6, SLACK = 0.28; // 从眼睛到铆钉；准星允许偏离多远
const DROP = 1.5, AWAY = 0.27;   // 挂着时脚底在铆钉下方多远、身体离墙多远

/** 准星对着、伸手够得着的铆钉的序号，没有则为 -1。eye 是眼睛的位置 */
export function pickRivet(eye: { x: number; y: number; z: number }, yaw: number, pitch: number) {
  const dx = -Math.sin(yaw) * Math.cos(pitch), dy = Math.sin(pitch), dz = -Math.cos(yaw) * Math.cos(pitch);
  let best = -1, least = SLACK;
  rivets.forEach((r, i) => {
    const x = r.x - eye.x, y = r.y - eye.y, z = r.z - eye.z, along = x * dx + y * dy + z * dz, d = Math.hypot(x, y, z);
    if (along < 0 || d > REACH) return;
    const off = Math.sqrt(Math.max(0, d * d - along * along));
    if (off < least && !wallBetween(eye.x, eye.y, eye.z, r.x, r.y, r.z)) { best = i; least = off; }
  });
  return best;
}

/** 挂在上面时脚底的位置 */
export const hangPoint = (r: Rivet) => ({ x: r.x + r.nx * AWAY, y: r.y - DROP, z: r.z + r.nz * AWAY });

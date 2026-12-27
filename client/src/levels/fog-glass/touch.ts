// 手与玻璃的接触，供人物动作和手里的物品使用。只影响画面，判定在服务器。
import { glassHit, touchButtons } from '../../../../shared/levels/fog-glass/pane.ts';
import { GLASS, inside } from '../../../../shared/levels/fog-glass/layout.ts';
import { eyeHeight } from '../../../../shared/player/sim.ts';
import type { View } from '../../net/session.ts';
import { tuning } from './tuning.ts';

/** 手指或布正按在玻璃上的位置。 */
export const touching = (v: View) => (v.buttons & touchButtons(v.holding) ? glassHit({ x: v.x, y: v.y + eyeHeight(v.h), z: v.z }, v.yaw, v.pitch, tuning.touchReach) : null);
/** 手和手里的东西不穿过玻璃：返回 x 应停在哪里。 */
export const stopAtGlass = (from: { x: number; y: number; z: number }, x: number, r: number) => {
  if (!inside(from)) return x;
  const limit = GLASS.half + r;
  return from.x < GLASS.x ? Math.min(x, GLASS.x - limit) : Math.max(x, GLASS.x + limit);
};

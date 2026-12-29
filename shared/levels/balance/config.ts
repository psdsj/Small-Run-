// 第三关「平衡板」的全部可调参数。第一个数是默认值；
// dev 分支也可以在游戏里按 F2 打开调参面板实时调整，点“保存当前配置”后存进 server/tuning.json，盖过这里的默认值。
import { defaultsOf, param, setIn } from '../../tuning.ts';

/** 倾斜角的上限（度）。场地按它留出高度，再大迷宫的角会碰到地面 */
export const TILT_LIMIT = 6;

export const PARAMS = {
  tiltPerPerson: param(2.9, 0.5, 6, 0.1, '每人压下多少（度）：一个人站在边缘时迷宫倾斜的角度，越靠近中间越小'),
  maxTilt: param(5, 1, TILT_LIMIT, 0.1, '最大倾斜角（度）'),
  tiltSpeed: param(3, 0.5, 3.3, 0.1, '倾斜速度（度/秒）：迷宫最快转多快'),
  tiltEase: param(2, 0.3, 10, 0.1, '倾斜的跟手程度：越大越快到位，越小越迟缓'),
  startTilt: param(0.5, 0, 6, 0.1, '小球起动角（度）：倾斜不到这个角度，小球不滚。比“每人压下多少”小，一个人就能通关'),
  rollAccel: param(3, 0.2, 10, 0.1, '小球加速度倍数：1 = 真实的重力'),
  rollDrag: param(0.4, 0, 5, 0.05, '小球滚动阻力：越大越快慢下来'),
  maxRoll: param(3, 0.5, 8, 0.1, '小球最高速度（米/秒）'),
  bounce: param(0.25, 0, 0.9, 0.05, '小球撞墙的弹性：0 = 不弹'),
  catchSpeed: param(2.5, 0.2, 8, 0.1, '进洞速度上限（米/秒）：比这快就从洞上滚过去'),
};
export type BalanceKey = keyof typeof PARAMS;
export type BalanceConfig = Record<BalanceKey, number>;
export const defaultConfig = (): BalanceConfig => defaultsOf(PARAMS);

/** 改一个参数；名称或数值非法则返回 false。 */
export const setParam = (config: BalanceConfig, key: unknown, value: unknown) => setIn(PARAMS, config, key, value);

// 第一关「起雾的玻璃」的全部可调参数。改 value 后重启即成为默认值；
// dev 分支也可以在游戏里按 F2 打开调参面板实时调整（只影响当前房间，重启后恢复这里的值）。

/** 雾结在哪间房的玻璃面上：-1 = A（热水壶所在），1 = B。只有这一侧能写和擦。热水壶须在这一侧，冰块须在另一侧。 */
export const FOG_SIDE = -1;

interface Param { value: number; min: number; max: number; step: number; label: string }
const param = (value: number, min: number, max: number, step: number, label: string): Param => ({ value, min, max, step, label });

export const PARAMS = {
  fogSeconds: param(5, 0.5, 30, 0.5, '起雾时长（秒）：两件道具都就位后，多久整面凝满'),
  holdSeconds: param(45, 0, 300, 1, '停留时长（秒）：任一道具离开后，雾保持多久'),
  fadeSeconds: param(15, 0.5, 120, 0.5, '消散时长（秒）：停留结束后，多久完全散去'),
  nearDistance: param(0.5, 0.1, 3, 0.05, '生效距离（米）：道具离玻璃多近才起作用'),
  edgeSpeed: param(0.6, 0.1, 1, 0.05, '蔓延差异：最远处的起雾速度是道具正对处的几成，1 = 整面同时'),
  minFilm: param(0.1, 0.05, 0.95, 0.05, '可写下限：手指下的雾不到几成就写不上'),
  touchReach: param(1.5, 0.5, 3, 0.1, '触摸距离（米）：眼睛离玻璃多近能写、能擦'),
  fingerRadius: param(0.014, 0.005, 0.06, 0.001, '笔迹半径（米）'),
  clothRadius: param(0.35, 0.05, 0.5, 0.01, '擦拭半径（米）'),
  fogOpacity: param(0.95, 0.2, 1, 0.01, '雾的最大不透明度（只影响画面）'),
};
export type GlassKey = keyof typeof PARAMS;
export type GlassConfig = Record<GlassKey, number>;
export const GLASS_KEYS = Object.keys(PARAMS) as GlassKey[];
export const defaultConfig = () => Object.fromEntries(GLASS_KEYS.map((k) => [k, PARAMS[k].value])) as GlassConfig;

/** 改一个参数；名称或数值非法则返回 false。 */
export function setParam(config: GlassConfig, key: unknown, value: unknown) {
  if (typeof key !== 'string' || !Object.hasOwn(PARAMS, key) || !Number.isFinite(value)) return false;
  const { min, max } = PARAMS[key as GlassKey];
  config[key as GlassKey] = Math.max(min, Math.min(max, value as number));
  return true;
}

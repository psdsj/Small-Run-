// 全部光强。这里的值就是默认值；dev 分支可以在游戏里按 F2 打开调参面板实时调整，只影响自己的画面，刷新后恢复。
export const LIGHTING = {
  daySun: 5.4, dayAmbient: 3.3,
  /** 清晨和黄昏额外加上的环境光 */
  duskAmbient: 1.1,
  moon: 0.1, nightAmbient: 0,
  /** 夜空和远雾的亮度倍数 */
  nightSky: 0.8,
  torch: 12, roomLamp: 5,
  /** 没有光源的区域（第二关的迷宫）：环境光；机关自身微光的亮度，1 = 原色 */
  darkAmbient: 0.12, darkGlow: 0.45,
};
/** 草木透光、云和水面的着色器按这组光强调的色，它们的明暗按与这里的比例变。改默认光强时不要动它 */
export const SHADER_BASE = { daySun: 5.4, dayAmbient: 3.3, duskAmbient: 1.1, moon: 1.3, nightAmbient: 1.7 };
export type LightKey = keyof typeof LIGHTING;
/** 正在使用的光强 */
export const lighting = { ...LIGHTING };

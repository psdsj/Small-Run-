// 全部光强。这里的值就是默认值；dev 分支可以在游戏里按 F2 实时调整，只影响自己的画面，刷新后恢复。
export const LIGHTING = {
  daySun: 5.4, dayAmbient: 3.3,
  /** 清晨和黄昏额外加上的环境光 */
  duskAmbient: 1.1,
  moon: 1.3, nightAmbient: 1.7,
  /** 夜空和远雾的亮度倍数 */
  nightSky: 1,
  torch: 7, roomLamp: 5,
};
export type LightKey = keyof typeof LIGHTING;
/** 正在使用的光强 */
export const lighting = { ...LIGHTING };

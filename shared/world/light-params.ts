// 全部光强的默认值和可调范围。只影响画面；放在 shared/ 是因为保存时服务器要校验。
import { param } from '../tuning.ts';

export const LIGHT_PARAMS = {
  daySun: param(5.4, 0, 12, 0.1, '白天 · 太阳'),
  dayAmbient: param(3.3, 0, 8, 0.05, '白天 · 环境光'),
  duskAmbient: param(1.1, 0, 4, 0.05, '清晨和黄昏 · 额外环境光'),
  moon: param(0.1, 0, 6, 0.05, '夜里 · 月光'),
  nightAmbient: param(0, 0, 6, 0.05, '夜里 · 环境光'),
  nightSky: param(0.8, 0, 3, 0.05, '夜里 · 天空和远雾亮度（倍）'),
  torch: param(12, 0, 40, 0.5, '手电'),
  roomLamp: param(5, 0, 30, 0.5, '关卡室内灯'),
  // 没有光源的区域（第二关的迷宫）；微光 1 = 原色
  darkAmbient: param(0.12, 0, 2, 0.01, '第二关迷宫 · 环境光'),
  darkGlow: param(0.45, 0, 1.5, 0.01, '第二关迷宫 · 按钮、图形、铆钉的微光'),
};

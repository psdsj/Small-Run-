// 各种音效的音量，都是倍数：1 = 代码里写的响度，0 = 不出声。只影响听到的；放在 shared/ 是因为保存时服务器要校验。
import { param } from '../tuning.ts';

const times = (label: string) => param(1, 0, 3, 0.05, label);

export const SOUND_PARAMS = {
  all: times('全部音效（不含玩家说话）'),
  floor: times('脚步 · 石板（建筑、关卡、房间内）'), grass: times('脚步 · 草地'), forest: times('脚步 · 林间'), gravel: times('脚步 · 碎石'),
  sand: times('脚步 · 沙滩'), rock: times('脚步 · 岩石'), water: times('脚步 · 蹚水'), swim: times('游泳 · 划水'), land: times('落地的闷响'),
  grab: times('抓起道具'), wood: times('放下木头、图案板入槽'), press: times('按下按钮'), door: times('推拉门、升降门'),
  dip: times('颜料笔蘸颜料'), paint: times('颜料笔上色'), clang: times('抓住铆钉'), warp: times('关卡大厅传送'), radio: times('对讲机提示音'), shutter: times('截图快门'),
  wait: times('显示器 · 等结果'), right: times('显示器 · 答对'), wrong: times('显示器 · 答错'),
  reel: times('第一关 · 抽题翻页'), morse: times('第二关 · 摩斯机'),
  drop: times('第三关 · 小球进洞'), creak: times('第三关 · 迷宫转动'),
};
export type SoundKey = keyof typeof SOUND_PARAMS;

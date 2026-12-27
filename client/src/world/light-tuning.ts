// 光强（调参面板 F2 里的一页，仅 DEV_TOOLS）。只改自己的画面，不发给服务器。
import { Panel, type TuningParam } from '../tuning-panel.ts';
import { LIGHTING, lighting, type LightKey } from './lighting.ts';

const param = (max: number, step: number, label: string): TuningParam => ({ min: 0, max, step, label });
const PARAMS: Record<LightKey | 'time', TuningParam> = {
  time: param(1, 0.005, '时刻：0 清晨，0.3 正午，0.6 黄昏，0.7–0.95 夜里；拖动后固定'),
  daySun: param(12, 0.1, '白天 · 太阳'),
  dayAmbient: param(8, 0.05, '白天 · 环境光'),
  duskAmbient: param(4, 0.05, '清晨和黄昏 · 额外环境光'),
  moon: param(6, 0.05, '夜里 · 月光'),
  nightAmbient: param(6, 0.05, '夜里 · 环境光'),
  nightSky: param(3, 0.05, '夜里 · 天空和远雾亮度（倍）'),
  torch: param(40, 0.5, '手电'),
  roomLamp: param(30, 0.5, '关卡室内灯'),
  darkAmbient: param(2, 0.01, '第二关迷宫 · 环境光'),
  darkGlow: param(1.5, 0.01, '第二关迷宫 · 按钮、图形、铆钉的微光'),
};

export function createLightPanel(root: HTMLElement) {
  const values = { time: 0, ...lighting };
  let fixed = false;
  const panel = new Panel<keyof typeof PARAMS>({
    root, params: PARAMS, values,
    change(key, value) {
      if (!Number.isFinite(value)) return;
      values[key] = Math.max(0, Math.min(PARAMS[key].max, value));
      if (key === 'time') fixed = true; else lighting[key] = values[key];
      panel.refresh();
    },
    reset() { fixed = false; Object.assign(lighting, LIGHTING); Object.assign(values, LIGHTING); panel.refresh(); },
    extra: { 时刻跟随游戏: () => { fixed = false; } },
  });
  /** 每帧一次：传入游戏的时刻，返回画面该用的时刻 */
  return (day: number) => {
    if (!fixed) { values.time = Math.round(day * 1000) / 1000; if (!root.hidden) panel.refresh(); }
    panel.show(`时刻 ${values.time.toFixed(3)}（${fixed ? '已固定' : '跟随游戏'}）· 只影响自己的画面`);
    return fixed ? values.time : day;
  };
}

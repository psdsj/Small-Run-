// 光强（调参面板 F2 里的一页，仅 DEV_TOOLS）。只改自己的画面，保存时才发给服务器。
import { param } from '../../../shared/tuning.ts';
import { LIGHT_PARAMS } from '../../../shared/world/light-params.ts';
import { Panel } from '../tuning-panel.ts';
import { lighting } from './lighting.ts';

const PARAMS = { time: param(0, 0, 1, 0.005, '时刻：0 清晨，0.3 正午，0.6 黄昏，0.7–0.95 夜里；拖动后固定，不会保存'), ...LIGHT_PARAMS };

export function createLightPanel(root: HTMLElement) {
  const values = { time: 0, ...lighting };
  let fixed = false;
  const panel = new Panel<keyof typeof PARAMS>({
    id: 'lights', root, params: PARAMS, values,
    change(key, value) { if (key === 'time') fixed = true; else lighting[key] = value; },
    reset() { fixed = false; },
    extra: { 时刻跟随游戏: () => { fixed = false; } },
  });
  /** 每帧一次：传入游戏的时刻，返回画面该用的时刻 */
  return (day: number) => {
    if (!fixed) values.time = Math.round(day * 1000) / 1000;
    if (!root.hidden) { Object.assign(values, lighting); panel.refresh(); }
    panel.show(`时刻 ${values.time.toFixed(3)}（${fixed ? '已固定' : '跟随游戏'}）· 只影响自己的画面`);
    return fixed ? values.time : day;
  };
}

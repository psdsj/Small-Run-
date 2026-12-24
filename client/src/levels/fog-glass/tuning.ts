// 第一关的调参面板（F4，仅 DEV_TOOLS）。改动发给服务器，由服务器通知房间里所有人。
import { defaultConfig, GLASS_KEYS, type GlassConfig, type GlassKey, PARAMS } from '../../../../shared/levels/fog-glass/config.ts';
import { Panel } from '../../tuning-panel.ts';

/** 当前房间正在使用的参数，由服务器下发 */
export const tuning: GlassConfig = defaultConfig();

export const createTuningPanel = (root: HTMLElement, change: (key: GlassKey, value: number) => void) => new Panel<GlassKey>({
  root, title: '第一关参数 · F4 关闭 · 点画面继续走动', params: PARAMS, values: tuning, change,
  reset: () => { for (const k of GLASS_KEYS) change(k, PARAMS[k].value); },
});

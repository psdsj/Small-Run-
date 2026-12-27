// 第一关的参数（调参面板 F2 里的一页，仅 DEV_TOOLS）。改动发给服务器，由服务器通知房间里所有人。
import { defaultConfig, GLASS_KEYS, type GlassConfig, type GlassKey, PARAMS } from '../../../../shared/levels/fog-glass/config.ts';
import { Panel } from '../../tuning-panel.ts';

/** 当前房间正在使用的参数，由服务器下发 */
export const tuning: GlassConfig = defaultConfig();

export const createTuningPanel = (root: HTMLElement, change: (key: GlassKey, value: number) => void, fog: () => void) => new Panel<GlassKey>({
  root, params: PARAMS, values: tuning, change,
  reset: () => { for (const k of GLASS_KEYS) change(k, PARAMS[k].value); },
  extra: { 立即起雾: fog },
});

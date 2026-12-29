// 第三关的参数（调参面板 F2 里的一页，仅 DEV_TOOLS）。改动发给服务器，由服务器通知房间里所有人。
import { type BalanceConfig, type BalanceKey, defaultConfig, PARAMS } from '../../../../shared/levels/balance/config.ts';
import { Panel } from '../../tuning-panel.ts';

/** 当前房间正在使用的参数，由服务器下发 */
export const tuning: BalanceConfig = defaultConfig();

export const createTuningPanel = (root: HTMLElement, change: (key: BalanceKey, value: number) => void, reset: () => void) => new Panel<BalanceKey>({
  id: 'balance', root, params: PARAMS, values: tuning, change,
  extra: { 小球回到起点: reset },
});

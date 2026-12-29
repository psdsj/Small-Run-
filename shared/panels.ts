// 全部参数面板。登记在这里的才能保存；保存的值在 server/tuning.json，见 server/tuning.ts。
import { PARAMS as balance } from './levels/balance/config.ts';
import { PARAMS as fogGlass } from './levels/fog-glass/config.ts';
import { defaultsOf } from './tuning.ts';
import { LIGHT_PARAMS } from './world/light-params.ts';
import { SOUND_PARAMS } from './world/sound-params.ts';

export const PANELS = { 'fog-glass': fogGlass, balance, lights: LIGHT_PARAMS, sounds: SOUND_PARAMS };
export type PanelId = keyof typeof PANELS;
export type PanelValues<P extends PanelId> = Record<keyof (typeof PANELS)[P] & string, number>;
export type AllValues = { [P in PanelId]: PanelValues<P> };
export const PANEL_IDS = Object.keys(PANELS) as PanelId[];
export const isPanel = (id: unknown): id is PanelId => typeof id === 'string' && Object.hasOwn(PANELS, id);
/** 代码里写的默认值，不含保存过的 */
export const builtIn = <P extends PanelId>(id: P) => defaultsOf<string>(PANELS[id]) as PanelValues<P>;

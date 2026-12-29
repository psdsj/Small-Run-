// 正在使用的光强。默认值在 shared/world/light-params.ts，保存过的由服务器下发；dev 分支可以在游戏里按 F2 实时调整，只影响自己的画面。
import { builtIn, type PanelValues } from '../../../shared/panels.ts';

/** 草木透光、云和水面的着色器按这组光强调的色，它们的明暗按与这里的比例变。改默认光强时不要动它 */
export const SHADER_BASE = { daySun: 5.4, dayAmbient: 3.3, duskAmbient: 1.1, moon: 1.3, nightAmbient: 1.7 };
export type Lights = PanelValues<'lights'>;
const usual: Lights = builtIn('lights');
export const lighting: Lights = { ...usual };

/** 服务器下发了默认光强。自己正调着的不动 */
export function setUsualLights(values: Lights) {
  const untouched = (Object.keys(usual) as (keyof Lights)[]).every((k) => lighting[k] === usual[k]);
  Object.assign(usual, values);
  if (untouched) Object.assign(lighting, usual);
}

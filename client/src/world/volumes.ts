// 正在使用的音效音量（倍数）。默认值在 shared/world/sound-params.ts，保存过的由服务器下发；dev 分支可以按 F2 实时调整，只影响自己听到的。
import { builtIn, type PanelValues } from '../../../shared/panels.ts';
import type { SoundKey } from '../../../shared/world/sound-params.ts';

export type Volumes = PanelValues<'sounds'>;
const usual: Volumes = builtIn('sounds');
export const volumes: Volumes = { ...usual };

/** 服务器下发了默认音量。自己正调着的不动 */
export function setUsualVolumes(values: Volumes) {
  const untouched = (Object.keys(usual) as SoundKey[]).every((k) => volumes[k] === usual[k]);
  Object.assign(usual, values);
  if (untouched) Object.assign(volumes, usual);
}

const tags = new WeakMap<Float32Array, { key: SoundKey; usual: number }>();
/** 标明一段波形归哪个音量管，播放时自动乘上，播放的地方不用管。usual：游戏里播放时一般给的响度，试听照它来 */
export function tag<T extends Float32Array>(samples: T, key: SoundKey, usual = 0.6) { tags.set(samples, { key, usual }); return samples; }
export const keyOf = (samples: Float32Array) => tags.get(samples)?.key;
export const usualLoudness = (samples: Float32Array) => tags.get(samples)?.usual ?? 0.6;
export const volumeOf = (key: SoundKey | undefined) => volumes.all * (key && key !== 'all' ? volumes[key] : 1);

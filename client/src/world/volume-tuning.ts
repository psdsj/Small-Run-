// 音效音量（调参面板 F2 里的一页，仅 DEV_TOOLS）。只改自己听到的，保存时才发给服务器。拖完一项自动放一遍，照游戏里近处的响度。
import { SOUND_PARAMS, type SoundKey } from '../../../shared/world/sound-params.ts';
import type { SoundList } from '../sound-preview.ts';
import { Panel } from '../tuning-panel.ts';
import { keyOf, volumes } from './volumes.ts';

/** play：放一段波形；click：放对讲机的提示音，它不是波形 */
export function createVolumePanel(root: HTMLElement, lists: SoundList[], play: (samples: Float32Array<ArrayBuffer>) => void, click: () => void) {
  const makes = lists.flatMap((l) => Object.values(l)), changed = new Set<SoundKey>();
  let timer = 0;
  function listen() {
    const [key] = changed, many = changed.size > 1;
    changed.clear();
    if (many) return; // 点了恢复默认，一下子全变了，不放
    if (key === 'radio') return click();
    const wanted = key === 'all' ? 'press' : key;
    for (const make of makes) { const samples = make(); if (keyOf(samples) === wanted) return play(samples); }
  }
  const panel = new Panel<SoundKey>({
    id: 'sounds', root, params: SOUND_PARAMS, values: volumes,
    change(key, value) { volumes[key] = value; changed.add(key); clearTimeout(timer); timer = window.setTimeout(listen, 200); },
  });
  root.querySelector('pre')!.textContent = '倍数：1 是原来的响度，0 不出声。拖完自动试听，只影响自己；点“保存当前配置”后对所有人生效。';
  return panel;
}

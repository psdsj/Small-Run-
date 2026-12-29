// 摩斯机的声音：老式电报机似的蜂鸣，长短按 shared/levels/maze/morse.ts 的节奏，和灯同步。
import { beats, CODES, codeSeconds } from '../../../../shared/levels/maze/morse.ts';
import { SOUND_RATE } from '../../net/voice.ts';
import { once } from '../../world/sounds.ts';

const PITCH = 620, EDGE = 0.006; // 起落各留几毫秒渐变，免得"啪"一声

const codes = CODES.map((_, code) => once('morse', () => {
  const out = new Float32Array(Math.ceil((codeSeconds(code) + 0.05) * SOUND_RATE));
  for (const [from, to] of beats(code)) {
    for (let i = Math.round(from * SOUND_RATE); i < to * SOUND_RATE; i++) {
      const t = i / SOUND_RATE, a = Math.PI * 2 * PITCH * t;
      out[i] = (Math.sin(a) + 0.25 * Math.sin(3 * a) + 0.1 * Math.sin(5 * a)) / 1.2 * Math.max(0, Math.min(1, (t - from) / EDGE, (to - t) / EDGE));
    }
  }
  return out;
}));
/** 编号来自网络，不认识的返回 null */
export const morseSound = (code: number) => codes[code]?.() ?? null;

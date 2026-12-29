// 结果显示器的声音：像一台小电子设备。等结果时每弹出一个表情"嘟"一声，一声比一声高；答对和答错是一对：答对是两声往上滑的音，答错是两声往下滑的"呜——"。
// 全部由代码合成，每种只在用到时生成一次。
import { FACES } from '../../../../shared/levels/fog-glass/puzzle.ts';
import { SOUND_RATE } from '../../net/voice.ts';
import { once } from '../../world/sounds.ts';

type Samples = Float32Array<ArrayBuffer>;
const TAU = Math.PI * 2;
const C5 = 523.25;
/** 比高音 do（C5）高几个半音的频率 */
const semitones = (n: number) => C5 * 2 ** (n / 12);

/** 从 at 秒起响一个音：柔和的电子音色，起音快，随后衰减。glide：结束时的频率是开始时的几倍 */
function note(out: Samples, at: number, frequency: number, seconds: number, gain: number, glide = 1) {
  const start = Math.round(at * SOUND_RATE), n = Math.min(out.length - start, Math.round(seconds * SOUND_RATE));
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / n;
    phase += TAU * frequency * glide ** t / SOUND_RATE;
    const tone = Math.sin(phase) + 0.3 * Math.sin(2 * phase) + 0.12 * Math.sin(3 * phase);
    out[start + i] += gain * tone * Math.min(1, i / 180) * Math.exp(-4.5 * t) * Math.min(1, (n - i) / 300); // 首尾各留一小段渐变，免得"啪"一声
  }
}

function make(seconds: number, write: (out: Samples) => void) {
  const out: Samples = new Float32Array(Math.round(seconds * SOUND_RATE));
  write(out);
  let peak = 1e-6;
  for (const v of out) peak = Math.max(peak, Math.abs(v));
  return out.map((v) => v / peak);
}

/** 等结果：第 face 个表情弹出来时的一声，音从低处滑上去，和表情弹出的动作一致；越往后越高，吊着胃口 */
const waits = Array.from({ length: FACES }, (_, face) => once('wait', () => make(0.16, (out) => note(out, 0, semitones([0, 2, 4, 7][face % 4] + 12 * Math.floor(face / 4)) * 0.7, 0.16, 1, 1 / 0.7))));
export const waitSound = (face: number) => waits[Math.max(0, Math.min(FACES - 1, face))]();

/** 答对：和答错是一对，同样的两声，只是往上滑。第二声更高、拖得更长，滑到高音 do 上 */
export const rightSound = once('right', () => make(0.95, (out) => {
  note(out, 0, semitones(-1.25), 0.26, 0.9, 2 ** (1.25 / 12));
  note(out, 0.3, semitones(7), 0.65, 1, 2 ** (5 / 12));
}));

/** 答错：两声往下滑的音，第二声更低、拖得更长 */
export const wrongSound = once('wrong', () => make(0.95, (out) => {
  note(out, 0, semitones(-5), 0.26, 0.9, 0.93);
  note(out, 0.3, semitones(-11), 0.65, 1, 0.72);
}));

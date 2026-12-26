// 道具和门的音效。全部由代码合成，不用外部素材；每种只在用到时生成一次。
import { SLIDE_SECONDS } from '../../../shared/levels/level.ts';
import { SOUND_RATE } from '../net/voice.ts';

type Samples = Float32Array<ArrayBuffer>;
/** 一个共振：频率（Hz）、响度、每秒衰减多少 */
type Mode = [frequency: number, loud: number, decay: number];

const TAU = Math.PI * 2;
const blank = (seconds: number): Samples => new Float32Array(Math.round(seconds * SOUND_RATE));

/** 从 at 秒起敲一下：几个很快衰减的共振，加上撞击瞬间的一小段噪声 */
function knock(out: Samples, at: number, modes: Mode[], noise: number, gain: number) {
  const start = Math.round(at * SOUND_RATE);
  let low = 0;
  for (let i = start; i < out.length; i++) {
    const t = (i - start) / SOUND_RATE;
    let v = 0;
    for (const [f, loud, decay] of modes) v += loud * Math.sin(TAU * f * t) * Math.exp(-decay * t);
    low += (Math.random() * 2 - 1 - low) * 0.5;
    out[i] += gain * (v + noise * low * Math.exp(-900 * t));
  }
}

/** 峰值调到 1；结尾淡出，免得截断处多出"啪"的一声 */
function finish(out: Samples) {
  let peak = 1e-6;
  for (const v of out) peak = Math.max(peak, Math.abs(v));
  const fade = Math.min(out.length, 300);
  for (let i = 0; i < out.length; i++) out[i] *= Math.min(1, (out.length - i) / fade) / peak;
  return out;
}

/** 只生成一次 */
function once(make: () => Samples) {
  let made: Samples | null = null;
  return () => (made ??= make());
}

/** 抓起道具：短促的一声"嗒" */
export const grabSound = once(() => {
  const out = blank(0.07);
  knock(out, 0, [[1500, 0.6, 120], [720, 1, 80]], 0.6, 1);
  return finish(out);
});

/** 放下木头的东西：闷而短的一声，紧跟着轻轻落稳的第二下 */
export const woodSound = once(() => {
  const out = blank(0.24), wood: Mode[] = [[240, 1, 38], [610, 0.7, 55], [1380, 0.35, 90]];
  knock(out, 0, wood, 0.5, 1);
  knock(out, 0.055, wood, 0.3, 0.3);
  return finish(out);
});

/** 推拉门滑一趟：滚轮的隆隆声随门的快慢起伏。关门时末尾撞上门框；开门时先松开门扣，到头轻轻一顿 */
function slide(shut: boolean) {
  const out = blank(SLIDE_SECONDS + 0.3), n = Math.round(SLIDE_SECONDS * SOUND_RATE);
  let low = 0, lower = 0, turn = 0;
  for (let i = 0; i < n; i++) {
    const t = i / n, speed = 4 * t * (1 - t); // 门板先加速后减速，见 puzzle-room.ts 的 update
    low += (Math.random() * 2 - 1 - low) * (0.04 + 0.1 * speed); // 滑得越快声音越亮
    lower += (low - lower) * 0.004;                              // 减掉最低的一段，免得只剩嗡嗡声
    turn += speed * 34 / SOUND_RATE;                             // 滚轮每转一圈响度起伏一次
    out[i] = (low - lower) * speed * (0.7 + 0.3 * Math.sin(TAU * turn)) * 2.5;
  }
  if (shut) knock(out, SLIDE_SECONDS * 0.92, [[85, 1, 22], [190, 0.6, 40], [520, 0.25, 70]], 0.6, 1);
  else {
    knock(out, 0, [[900, 0.5, 120], [310, 0.6, 70]], 0.5, 0.5);
    knock(out, SLIDE_SECONDS * 0.94, [[110, 1, 30], [260, 0.4, 50]], 0.3, 0.45);
  }
  return finish(out);
}
const shutSound = once(() => slide(true)), openSound = once(() => slide(false));
export const doorSound = (shut: boolean) => (shut ? shutSound() : openSound());

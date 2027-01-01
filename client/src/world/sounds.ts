// 道具和门的音效。全部由代码合成，不用外部素材；每种只在用到时生成一次。
import { DEV_TOOLS } from '../../../shared/flags.ts';
import { SLIDE_SECONDS } from '../../../shared/levels/level.ts';
import type { SoundList } from '../sound-preview.ts';
import type { SoundKey } from '../../../shared/world/sound-params.ts';
import { SOUND_RATE } from '../net/voice.ts';
import { tag } from './volumes.ts';

export type Samples = Float32Array<ArrayBuffer>;
/** 一个共振：频率（Hz）、响度、每秒衰减多少 */
export type Mode = [frequency: number, loud: number, decay: number];

export const TAU = Math.PI * 2;
export const blank = (seconds: number): Samples => new Float32Array(Math.round(seconds * SOUND_RATE));

/** 从 at 秒起敲一下：几个很快衰减的共振，加上撞击瞬间的一小段噪声。bright：噪声有多亮，0–1，越小越闷 */
export function knock(out: Samples, at: number, modes: Mode[], noise: number, gain: number, bright = 0.5) {
  const start = Math.round(at * SOUND_RATE);
  let low = 0;
  for (let i = start; i < out.length; i++) {
    const t = (i - start) / SOUND_RATE;
    let v = 0;
    for (const [f, loud, decay] of modes) v += loud * Math.sin(TAU * f * t) * Math.exp(-decay * t);
    low += (Math.random() * 2 - 1 - low) * bright;
    out[i] += gain * (v + noise * low * Math.exp(-900 * t));
  }
}

/** 峰值调到 1；结尾淡出，免得截断处多出"啪"的一声 */
export function finish(out: Samples) {
  let peak = 1e-6;
  for (const v of out) peak = Math.max(peak, Math.abs(v));
  const fade = Math.min(out.length, 300);
  for (let i = 0; i < out.length; i++) out[i] *= Math.min(1, (out.length - i) / fade) / peak;
  return out;
}

/** 只生成一次。key：归哪个音量管，见 shared/world/sound-params.ts */
export function once(key: SoundKey | null, make: () => Samples) {
  let made: Samples | null = null;
  return () => (made ??= key ? tag(make(), key) : make());
}

// 实木的敲击声：只有几百赫兹以下的共振，噪声也压得很暗；一有高频就像在敲塑料或薄板
const DULL = 0.1;

/** 抓起道具：手掌拍在实木上似的一声短促的"笃" */
export const grabSound = once('grab', () => {
  const out = blank(0.12);
  knock(out, 0, [[185, 1, 48], [410, 0.4, 75]], 0.3, 1, DULL);
  return finish(out);
});

/** 放下木头的东西：比抓起更低更沉的一声，紧跟着轻轻落稳的第二下 */
export const woodSound = once('wood', () => {
  const out = blank(0.3), wood: Mode[] = [[125, 1, 30], [270, 0.55, 45], [520, 0.15, 80]];
  knock(out, 0, wood, 0.35, 1, DULL);
  knock(out, 0.06, wood, 0.2, 0.3, DULL);
  return finish(out);
});

/** 按下按钮：塑料按帽到底的一声"咔" */
export const pressSound = once('press', () => {
  const out = blank(0.1);
  knock(out, 0, [[210, 1, 50], [620, 0.5, 90]], 0.5, 1, 0.3);
  return finish(out);
});

/** 笔头蘸进颜料：湿漉漉的一声"咕"，音高往上翘，拔出来时再轻轻"啵"一下 */
export const dipSound = once('dip', () => {
  const out = blank(0.3);
  const bubble = (at: number, from: number, to: number, seconds: number, gain: number) => {
    let turn = 0;
    for (let i = 0, n = Math.round(seconds * SOUND_RATE); i < n; i++) {
      const t = i / n;
      turn += (from + (to - from) * t * t) / SOUND_RATE;
      out[Math.round(at * SOUND_RATE) + i] += gain * Math.sin(TAU * turn) * Math.sin(Math.PI * t) ** 0.7;
    }
  };
  bubble(0, 150, 330, 0.12, 1); bubble(0.16, 300, 720, 0.07, 0.55);
  return finish(out);
});

/** 在身上刷一笔：刷毛沾着颜料来回两下的"唰唰" */
export const paintSound = once('paint', () => {
  const out = blank(0.36);
  let low = 0, lower = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / SOUND_RATE, second = t > 0.17, k = (second ? t - 0.17 : t) / 0.17, loud = k < 1 ? Math.sin(Math.PI * k) ** 1.5 : 0;
    low += (Math.random() * 2 - 1 - low) * (second ? 0.22 : 0.3); // 第二下往回刷，声音暗一点
    lower += (low - lower) * 0.05;
    out[i] = (low - lower) * loud * (second ? 0.8 : 1);
  }
  return finish(out);
});

/** 手掌抓住铆钉：金属的一声"锵"，余音很短 */
export const clangSound = once('clang', () => {
  const out = blank(0.35);
  knock(out, 0, [[540, 1, 16], [1310, 0.6, 22], [2170, 0.3, 34]], 0.4, 1, 0.5);
  return finish(out);
});

/** 关卡大厅的传送：一阵风由低到高卷过去，末尾两声轻轻的铃 */
export const warpSound = once('warp', () => {
  const out = blank(0.9), n = Math.round(0.6 * SOUND_RATE);
  let low = 0, lower = 0;
  for (let i = 0; i < n; i++) {
    const t = i / n;
    low += (Math.random() * 2 - 1 - low) * (0.03 + 0.3 * t * t);
    lower += (low - lower) * 0.02;
    out[i] = (low - lower) * Math.sin(Math.PI * t) ** 1.5 * 1.6;
  }
  knock(out, 0.42, [[660, 1, 9], [1320, 0.25, 14]], 0, 0.35); knock(out, 0.52, [[990, 1, 9], [1980, 0.25, 14]], 0, 0.35);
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
const shutSound = once('door', () => slide(true)), openSound = once('door', () => slide(false));
export const doorSound = (shut: boolean) => (shut ? shutSound() : openSound());

/**
 * 拍照：相机的"咔嚓"。照一段快门录音量出来的：每一下的时刻和响度、各自最响的频段、中间那段马达声的音高，
 * 再用合成去贴近；只参考这些特征，不使用录音本身。
 * 录音里是这样的：0.1 秒内连着五下又脆又亮的机械声（反光镜弹起、快门帘开合，各个频段都有，5 kHz 上下最响，有的带一点几百赫兹的闷响），
 * 接着近 0.2 秒很轻的卷片马达声（1.6 kHz 附近的一窄条噪声），最后反光镜落回去，轻轻磕两下。
 */
export const shutterSound = once('shutter', () => {
  const out = blank(0.38);
  /** 机械的一下：一小段很快衰减的噪声，原样留一点，其余过一个以 tone 为中心的宽带通；body 是零件本身的几个共振。只用正弦会像"叮"的一声，不像机械 */
  const clack = (at: number, loud: number, decay: number, tone: number, body: Mode[]) => {
    const start = Math.round(at * SOUND_RATE), f = 2 * Math.sin(Math.PI * tone / SOUND_RATE);
    let low = 0, band = 0;
    for (let i = start; i < Math.min(out.length, start + Math.round(0.07 * SOUND_RATE)); i++) {
      const t = (i - start) / SOUND_RATE, x = Math.random() * 2 - 1;
      low += f * band; band += f * (x - low - 0.4 * band);
      let v = band * 0.5 + x * 0.18;
      for (const [hz, amount] of body) v += amount * Math.sin(TAU * hz * t);
      out[i] += loud * v * Math.exp(-decay * t) * Math.min(1, t * 4000);
    }
  };
  clack(0, 0.47, 130, 5100, [[900, 0.1, 0]]);
  clack(0.02, 0.44, 170, 6000, [[180, 0.12, 0], [1270, 0.07, 0]]);
  clack(0.042, 0.5, 140, 4800, [[2000, 0.06, 0]]);
  clack(0.082, 0.44, 150, 5600, [[450, 0.1, 0], [800, 0.1, 0]]);
  clack(0.107, 0.2, 140, 5400, [[800, 0.06, 0]]);
  // 马达：噪声过一个 1.6 kHz 的窄带，响度只有前面那几下的十分之一
  const from = Math.round(0.12 * SOUND_RATE), to = Math.round(0.312 * SOUND_RATE), f = 2 * Math.sin(Math.PI * 1600 / SOUND_RATE);
  let low = 0, band = 0;
  for (let i = from; i < to; i++) {
    const t = (i - from) / (to - from);
    low += f * band; band += f * (Math.random() * 2 - 1 - low - 0.22 * band);
    out[i] += band * 0.016 * Math.min(1, t * 12, (1 - t) * 30);
  }
  clack(0.31, 0.2, 200, 4600, [[2000, 0.07, 0]]);
  clack(0.322, 0.3, 170, 1500, [[2540, 0.07, 0]]);
  return finish(out);
});

/** 给音效预览面板列出来 */
export const previews: SoundList = DEV_TOOLS ? { 抓起道具: grabSound, 放下木头: woodSound, 按下按钮: pressSound, 颜料笔蘸颜料: dipSound, 颜料笔上色: paintSound, 抓住铆钉: clangSound, 关卡大厅传送: warpSound, 推拉门关上: shutSound, 推拉门打开: openSound, 截图快门: shutterSound } : {};

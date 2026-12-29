// 脚步声：踩在不同地面上各有一种，由代码合成。什么时候落脚由 Avatar 从走路动作里得出，这里只管声音。
// 音色照原版各种地面的脚步声量出来的特征来做（频谱、起音和衰减的快慢、沙沙声相对闷响有多大），没有用它的录音：
// 原版的角色是软软的光脚，脚步几乎全是 40–80 赫兹的一声闷响，地面的质感只是盖在上面薄薄的一层。
// 质感那一层是用噪声做的，照原版的量放进去听起来像杂音，所以比原版压得更低、更暗：宁可闷一点，也要干净。
import { DEV_TOOLS } from '../../../shared/flags.ts';
import { isSwimming } from '../../../shared/player/sim.ts';
import { type Surface, surfaceAt } from '../env/surface.ts';
import { SOUND_RATE } from '../net/voice.ts';
import type { SoundList } from '../sound-preview.ts';
import { blank, finish, type Samples, TAU } from './sounds.ts';
import { tag } from './volumes.ts';

const rand = (from: number, to: number) => from + Math.random() * (to - from);
const pole = (hz: number) => 1 - Math.exp(-TAU * hz / SOUND_RATE);

/** 脚掌压实地面的一声闷响。attack 秒内升起来，越软的地面升得越慢；之后每秒衰减 decay */
function thump(out: Samples, at: number, hz: number, decay: number, gain: number, attack = 0.003) {
  for (let i = Math.round(at * SOUND_RATE); i < out.length; i++) {
    const t = i / SOUND_RATE - at;
    out[i] += gain * Math.sin(TAU * hz * t) * (1 - Math.exp(-t / attack)) * Math.exp(-decay * t);
  }
}

/** 从 at 秒起的一段沙沙声：只留 low–high 赫兹之间的噪声，attack 秒升到最响，之后每秒衰减 decay */
function hiss(out: Samples, at: number, low: number, high: number, attack: number, decay: number, gain: number) {
  const a = pole(high), b = pole(low);
  let first = 0, top = 0, bottom = 0;
  for (let i = Math.round(at * SOUND_RATE); i < out.length; i++) {
    const t = i / SOUND_RATE - at;
    first += (Math.random() * 2 - 1 - first) * a; top += (first - top) * a; bottom += (top - bottom) * b; // 高的一侧切两次，不然"嚓"里全是嘶嘶声
    out[i] += gain * (top - bottom) * Math.min(1, t / attack) * Math.exp(-decay * Math.max(0, t - attack));
  }
}

// 水声由两样拼成：水面被拍开的"啪"，和溅起来的一颗颗水花。不用音高会滑动的声音，那听起来是冒泡；也不用连成一片的噪声，那听起来是风

/** 水面被拍开：attack 秒内到最响，25 毫秒就落下去，留一层很轻的尾巴 tail（0–1）每秒衰减 fall。从 250 赫兹到 13 千赫兹各个音区一样响，所以又脆又实 */
function slap(out: Samples, at: number, attack: number, tail: number, fall: number, gain: number) {
  const bass = pole(250), air = pole(11000);
  let a = 0, b = 0, c = 0, low = 0, top = 0;
  for (let i = Math.round(at * SOUND_RATE); i < out.length; i++) {
    const t = i / SOUND_RATE - at, white = Math.random() * 2 - 1;
    a = 0.99765 * a + white * 0.099; b = 0.963 * b + white * 0.2965; c = 0.57 * c + white * 1.0527; // 粉红噪声
    const pink = a + b + c + white * 0.1848;
    low += (pink - low) * bass; top += (pink - low - top) * air;
    const swell = t < attack ? (t / attack) ** 3 : (1 - tail) * Math.exp(-160 * (t - attack)) + tail * Math.exp(-fall * (t - attack));
    out[i] += gain * 0.3 * top * swell;
  }
}

/** 溅起的水花陆续落回水面：from–to 秒之间落 count 颗，先密后疏、越来越轻（rush 越大越集中在开头）。每颗是几毫秒的一小声，大小、高低都不同，音高不变 */
function spray(out: Samples, from: number, to: number, count: number, rush: number, gain: number) {
  const dark = pole(5000);
  for (let d = 0; d < count; d++) {
    const when = Math.random() ** rush, start = Math.round((from + (to - from) * when) * SOUND_RATE);
    const hz = 700 * 8 ** (Math.random() ** 1.4), f = 2 * Math.sin(Math.PI * hz / SOUND_RATE), damp = rand(0.15, 0.6), fade = rand(180, 500);
    const loud = gain * (1 - 0.8 * when) * (0.15 + 0.85 * Math.random() ** 4);
    let low = 0, band = 0, soft = 0;
    for (let i = 0, n = Math.round(6 / fade * SOUND_RATE); i < n && start + i < out.length; i++) {
      const t = i / SOUND_RATE;
      low += f * band; band += f * ((Math.random() * 2 - 1) * Math.exp(-fade * t) - low - damp * band);
      soft += (band - soft) * dark;
      out[start + i] += loud * soft * Math.min(1, t / 0.0008);
    }
  }
}

/** 最后 0.15 秒收到零，水声的尾巴长，不收会"咔"地断掉 */
function fade(out: Samples) {
  const n = Math.round(0.15 * SOUND_RATE);
  for (let i = 0; i < n; i++) out[out.length - 1 - i] *= i / n;
  return out;
}

/** 每一步都略有不同：同一种声音备几份，每次换一份，不然像机器在敲 */
function variants(make: () => Samples, count = 6) {
  let made: Samples[] | null = null, last = -1;
  return () => {
    made ??= Array.from({ length: count }, () => finish(make()));
    let i = last;
    while (i === last) i = Math.floor(Math.random() * made.length);
    return made[last = i];
  };
}

// 各种地面注释里的"质感"分贝数，是原版里 300 赫兹以上的部分相对闷响的大小；这里实际给的比它小
const STEPS: Record<Surface, () => Samples> = {
  // 人造的地面和房间里（原版的混凝土）：最沉闷的一种，40 赫兹上下的一声，质感只有 −20 分贝，几乎听不出鞋底
  floor: variants(() => {
    const out = blank(0.2), f = rand(0.9, 1.12);
    thump(out, 0, 40 * f, 70, 1, 0.006); thump(out, 0, 63 * f, 45, 0.45, 0.006); thump(out, 0, 100 * f, 60, 0.2, 0.006);
    hiss(out, 0, 200, 500, 0.008, 60, 0.12);
    return out;
  }),
  // 天然的岩石（原版的花岗岩）：闷响高一些，带一点 250–800 赫兹的硬度，−13 分贝
  rock: variants(() => {
    const out = blank(0.2), f = rand(0.9, 1.12);
    thump(out, 0, 62 * f, 40, 1, 0.008); thump(out, 0, 95 * f, 55, 0.35, 0.008);
    hiss(out, 0, 250, 900, 0.008, 45, 0.25);
    return out;
  }),
  // 草地：闷响来得慢，上面一层很轻的草叶声，−21 分贝。走得最久的就是它，所以比原版更软、更暗，久听不吵
  grass: variants(() => {
    const out = blank(0.27), f = rand(0.9, 1.12);
    thump(out, 0.03, 62 * f, 70, 1, 0.02); thump(out, 0.03, 105 * f, 80, 0.12, 0.02);
    hiss(out, 0.005, 400, 2200, 0.03, 35, 0.04);
    return out;
  }),
  // 林间（原版的落叶）：闷响更慢更软，落叶的沙沙声拖得长，−10 分贝
  forest: variants(() => {
    const out = blank(0.36), f = rand(0.9, 1.12);
    thump(out, 0.02, 62 * f, 25, 1, 0.03); thump(out, 0.02, 110 * f, 30, 0.35, 0.03);
    hiss(out, 0.01, 400, 4000, 0.06, 16, 0.1);
    return out;
  }),
  // 碎石路和卵石滩（原版的泥土地）：质感比闷响还大，集中在 400–800 赫兹，是土和小石子被踩实的"噗嚓"
  gravel: variants(() => {
    const out = blank(0.22), f = rand(0.9, 1.12);
    thump(out, 0.008, 62 * f, 60, 1, 0.006);
    hiss(out, 0, 330, 620, 0.015, 35, 0.9);
    return out;
  }),
  // 沙滩（原版的干沙）：闷响最低，脚陷进去时 500 赫兹和 2–3 千赫兹各有一层"嚓"，−9 分贝
  sand: variants(() => {
    const out = blank(0.26), f = rand(0.9, 1.12);
    thump(out, 0.015, 40 * f, 60, 1, 0.015);
    hiss(out, 0.01, 380, 620, 0.035, 28, 0.35);
    hiss(out, 0.01, 1800, 3200, 0.035, 30, 0.08);
    return out;
  }),
  // 蹚水：照一段慢慢蹚水的录音量出来的特征做。脚拍开水面，十几毫秒的一声"啪"，随后半秒水花稀稀落落，
  // 比那一声轻 15–20 分贝；有时后脚带起的水再轻轻"啪"一下
  water: variants(() => {
    const out = blank(0.75);
    slap(out, 0, 0.014, 0.12, 9, 1);
    if (Math.random() < 0.6) slap(out, rand(0.09, 0.3), 0.01, 0.15, 14, rand(0.15, 0.35));
    spray(out, 0.02, 0.6, 70, 1.6, 0.4);
    return fade(out);
  }),
};

/** 游泳时划一下水：和蹚水同样的水声，但手是滑进水里的，所以"啪"得轻，主要是手臂拨开水的一大片水花，密起来再散开 */
const strokeSound = variants(() => {
  const out = blank(1.1);
  slap(out, 0, 0.03, 0.15, 7, 0.55);
  slap(out, rand(0.13, 0.18), 0.07, 0.22, 7, 0.6); slap(out, rand(0.3, 0.38), 0.03, 0.2, 9, rand(0.25, 0.4));
  spray(out, 0.02, 0.5, 90, 1, 0.45); spray(out, 0.3, 0.95, 60, 1.5, 0.4);
  return fade(out);
});

/** 跳起或摔下来落地：两只脚一先一后砸在地上的两声闷响，叠在那种地面的脚步声上 */
const landSound = variants(() => {
  const out = blank(0.32), f = rand(0.9, 1.1);
  const second = rand(0.1, 0.14);
  thump(out, 0.02, 55 * f, 50, 1, 0.006); thump(out, 0.02, 100 * f, 60, 0.3, 0.006);
  thump(out, second, 58 * f, 50, 0.8, 0.006); thump(out, second, 105 * f, 60, 0.25, 0.006);
  return out;
}, 4);

// 各种地面的音量。波形都调到了同样的峰值；闷响为主的听起来轻，质感多的听起来响，所以后者压低。草地走得最久，单独再轻一半
const LOUD: Record<Surface, number> = { floor: 0.5, rock: 0.48, grass: 0.22, forest: 0.4, gravel: 0.4, sand: 0.42, water: 0.5 };
const LAND = 0.6, STROKE = 0.3;
const step = (on: Surface) => tag(STEPS[on](), on, LOUD[on]), land = () => tag(landSound(), 'land', LAND), stroke = () => tag(strokeSound(), 'swim', STROKE);

type Play = (samples: Samples, at: { x: number; y: number; z: number }, volume: number) => void;

/** stepped、landed、stroked：这一帧有一只脚落地、整个人落地、游泳划了一下水，以及有多重（0–1），见 Avatar */
export function hearSteps(play: Play, v: { x: number; y: number; z: number; grounded: boolean }, stepped: number, landed: number, stroked: number) {
  if (stroked) play(stroke(), v, STROKE * stroked);
  if (!stepped && !landed) return;
  const on = isSwimming(v) ? 'water' : surfaceAt(v.x, v.y, v.z);
  if (!on) return; // 踩在队友头上或球上：不出声，免得凭空响起石板声
  play(step(on), v, LOUD[on] * (landed ? 0.6 + 0.4 * landed : stepped));
  if (landed && on !== 'water') play(land(), v, LAND * landed);
}

/** 给音效预览面板列出来 */
export const stepPreviews: SoundList = DEV_TOOLS ? { 石板脚步: () => step('floor'), 岩石脚步: () => step('rock'), 草地脚步: () => step('grass'), 林间脚步: () => step('forest'), 碎石脚步: () => step('gravel'), 沙滩脚步: () => step('sand'), 蹚水: () => step('water'), 游泳划水: stroke, 落地: land } : {};

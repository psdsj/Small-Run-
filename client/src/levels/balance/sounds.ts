// 「平衡板」的声音：小球滚动、撞墙、进洞，迷宫转动时的木头吱呀声。全部由代码合成。
import { SOUND_RATE } from '../../net/voice.ts';
import { blank, finish, knock, once, TAU } from '../../world/sounds.ts';

/** 滚过一小段木板：几下疏密不一的闷响，连着播放就是咕噜噜的滚动声 */
export const rollSound = once(null, () => {
  const out = blank(0.28);
  for (const [at, gain] of [[0, 0.8], [0.045, 0.5], [0.1, 1], [0.15, 0.55], [0.205, 0.7]]) knock(out, at, [[150, 1, 55], [330, 0.35, 80]], 0.15, gain, 0.08);
  return finish(out);
});

/** 小球撞在木墙上 */
export const hitSound = once(null, () => {
  const out = blank(0.16);
  knock(out, 0, [[260, 1, 42], [560, 0.5, 65], [980, 0.15, 95]], 0.3, 1, 0.15);
  return finish(out);
});

/** 小球落进洞里：一声闷响，再弹两下 */
export const dropSound = once('drop', () => {
  const out = blank(0.7);
  for (const [at, gain] of [[0.08, 1], [0.27, 0.45], [0.38, 0.2]]) knock(out, at, [[105, 1, 20], [235, 0.6, 32], [470, 0.2, 55]], 0.25, gain, 0.1);
  return finish(out);
});

/** 迷宫开始转动：木头受力，低低地"吱——呀"一声 */
export const creakSound = once('creak', () => {
  const out = blank(0.8);
  let turn = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / out.length;
    turn += (34 + 22 * Math.sin(Math.PI * t) + 5 * Math.sin(TAU * t * 3)) / SOUND_RATE; // 一格一格地打滑，越快音越高
    const p = turn % 1, since = p / 50;
    out[i] = Math.exp(-p * 9) * (Math.sin(TAU * 240 * since) + 0.5 * Math.sin(TAU * 430 * since)) * Math.sin(Math.PI * t) ** 1.2;
  }
  return finish(out);
});

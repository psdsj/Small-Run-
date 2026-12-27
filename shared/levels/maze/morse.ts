// 摩斯码：点划的内容和节奏。灯、声音和“机器响完了没有”都按这里算，才会对得上。

/** 9 种码，各 5 位，1 为划。任意两种至少差两位，听错一位不会恰好成了另一种；没有全点和全划。与真实的摩斯电码无关 */
export const CODES: readonly (readonly (0 | 1)[])[] = [
  [1, 1, 0, 0, 0], [0, 1, 1, 0, 0], [0, 0, 1, 1, 0], [0, 0, 0, 1, 1], [1, 0, 1, 0, 0],
  [0, 1, 0, 1, 0], [1, 0, 0, 0, 1], [1, 1, 1, 1, 0], [0, 1, 1, 1, 1],
];
/** 一个点多长（秒）。划是 3 个点，间隔 1 个点 */
export const UNIT = 0.2;
const DASH = 3, GAP = 1;

/** 每一下从第几秒响到第几秒 */
export function beats(code: number) {
  let t = 0;
  return CODES[code].map((dash) => { const from = t, to = t + (dash ? DASH : 1) * UNIT; t = to + GAP * UNIT; return [from, to] as const; });
}
/** 整段多长（秒） */
export const codeSeconds = (code: number) => beats(code).at(-1)![1];
/** 开始后第 t 秒灯是不是亮着 */
export const lit = (code: number, t: number) => beats(code).some(([from, to]) => t >= from && t < to);

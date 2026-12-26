// 30 种颜料。编号从 1 开始，0 = 没有颜料。颜料盘、笔头和身上用同一份，图案由 client/src/world/dye-art.ts 画。

export type Print = 'dots' | 'stripes' | 'swirl' | 'plaid' | 'zigzag' | 'stars' | 'hearts' | 'flowers' | 'cow' | 'leopard';
/** colors：渐变从上到下；印花的第一个是底色。四肢和名单上的圆点只用第一个 */
export interface Dye { colors: string[]; print?: Print }

/** 颜料盘每排几格；一排纯色、一排渐变、一排印花 */
export const PER_ROW = 10;
const INK = '#2e3038', MILK = '#f1ede4';

export const DYES: Dye[] = [
  ...['#e4572e', '#f3a712', '#f6d55c', '#7fb069', '#4ea5d9', '#3d5a98', '#8d6cab', '#d66ba0', MILK, INK].map((c) => ({ colors: [c] })),

  { colors: ['#f6d55c', '#e4572e'] }, { colors: ['#f3a712', '#d6457f'] }, { colors: ['#f49ac1', '#8d6cab'] }, { colors: ['#b08be0', '#33478f'] }, { colors: ['#8fe0e6', '#2f62b5'] },
  { colors: ['#e8f07a', '#2a9d8f'] }, { colors: ['#f7f1e3', '#4ea5d9'] }, { colors: ['#ffd1dc', '#fff3c4', '#a5dff0'] }, { colors: ['#e4572e', '#8a2f5c', '#26264a'] }, { colors: ['#e4572e', '#f6d55c', '#55b36e', '#4279c9', '#8d5bb8'] },

  { colors: ['#e4572e', MILK], print: 'dots' }, { colors: ['#3d6fb6', MILK], print: 'stripes' }, { colors: ['#f1ede4', '#e23b4e'], print: 'swirl' }, { colors: ['#d8433b', INK, '#f6d55c'], print: 'plaid' }, { colors: ['#f6d55c', '#2a9d8f'], print: 'zigzag' },
  { colors: ['#33478f', '#f6d55c'], print: 'stars' }, { colors: ['#f7bfd2', '#dd3d64'], print: 'hearts' }, { colors: ['#7fb069', MILK, '#f3a712'], print: 'flowers' }, { colors: [MILK, INK], print: 'cow' }, { colors: ['#e8b25a', '#4a2c1d', '#b8752f'], print: 'leopard' },
];

export const isDye = (n: number) => Number.isInteger(n) && n >= 1 && n <= DYES.length;
export const dyeOf = (n: number) => DYES[n - 1];

/** 头、胸、臀三个球各自的颜料编号 */
export type Look = [head: number, chest: number, belly: number];
const VIVID = 8; // 前 8 种是彩色，后两种是白和黑
/** 刚进来时的颜色：头和胸同色，臀部不同；房间里 12 个人互不相同 */
export function startingLook(n: number): Look {
  const main = n % VIVID;
  return [main + 1, main + 1, (main + 3 + Math.floor(n / VIVID)) % VIVID + 1];
}

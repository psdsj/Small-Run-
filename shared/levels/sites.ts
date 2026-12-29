// 关卡场地：所有关卡在一块专门的平地上从西往东排成一排，正门都朝北、对齐在一条线上，不受树石和起伏地形的影响。
// 加关卡只要在 WIDTHS 末尾写上它有多宽，位置自动算出。这个文件不能引用别的文件：terrain.ts 要用它。

/** 各关占多宽（米，X 方向，含外墙和屋檐） */
const WIDTHS = { 'fog-glass': 14, maze: 27, balance: 37 };
export type LevelId = keyof typeof WIDTHS;
/** 相邻两关之间的空地 */
const GAP = 12;

/** 全部关卡，顺序与 shared/levels/index.ts 相同 */
export const LEVEL_IDS = Object.keys(WIDTHS) as LevelId[];
/** 整排多宽 */
export const ROW = LEVEL_IDS.reduce((n, id) => n + WIDTHS[id], GAP * (LEVEL_IDS.length - 1));
export const levelWidth = (id: LevelId) => WIDTHS[id];
/** 这一关的中线离整排中心多远 */
export function levelOffset(id: LevelId) {
  let x = -ROW / 2;
  for (const other of LEVEL_IDS) { if (other === id) break; x += WIDTHS[other] + GAP; }
  return x + WIDTHS[id] / 2;
}

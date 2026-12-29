// 所有关卡的布局。加关卡：在这里、server/levels/index.ts 和 client/src/levels/index.ts 各登记一次。
// 步骤见 dev 分支的 docs/level-guide.md。新关卡加在末尾，已有物品的编号才不变。
import { fogGlass } from './fog-glass/layout.ts';
import { balance } from './balance/layout.ts';
import { maze } from './maze/layout.ts';
import type { LevelLayout } from './level.ts';

export const levels: LevelLayout[] = [fogGlass, maze, balance];

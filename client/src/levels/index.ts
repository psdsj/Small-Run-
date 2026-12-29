// 所有关卡的画面。
import { BalanceView } from './balance/view.ts';
import { FogGlassView } from './fog-glass/view.ts';
import type { LevelContext, LevelView } from './level.ts';
import { MazeView } from './maze/view.ts';

export const createLevelViews = (context: LevelContext): LevelView[] => [new FogGlassView(context), new MazeView(context), new BalanceView(context)];

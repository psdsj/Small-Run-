// 所有关卡的画面。
import { FogGlassView } from './fog-glass/view.ts';
import type { LevelContext, LevelView } from './level.ts';

export const createLevelViews = (context: LevelContext): LevelView[] => [new FogGlassView(context)];

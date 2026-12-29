// 所有关卡的服务器规则。
import { BalanceRun } from './balance.ts';
import { FogGlassRun } from './fog-glass.ts';
import type { LevelHost, LevelRun } from './level.ts';
import { MazeRun } from './maze.ts';

export const createLevels = (host: LevelHost): LevelRun[] => [new FogGlassRun(host), new MazeRun(host), new BalanceRun(host)];

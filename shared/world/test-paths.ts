// 试听脚步声用的路面（仅 DEV_TOOLS）：小岛广场东南、关卡大厅东边，每种地面一条，并排铺在平地上。
import { DEV_TOOLS } from '../flags.ts';
import { type Ground, PALETTE, type Solid, solid } from './solid.ts';
import { GROUND } from './terrain.ts';

const WIDE = 2, WEST = 5.5, NORTH = 12.5, SOUTH = 19.5;
export const PATH_TOP = GROUND + 0.06;
/** 从西往东的顺序。颜色只在侧面看得到，顶面由 client/src/env/test-paths.ts 铺上照片材质 */
const LANES: [Ground, string][] = [['floor', PALETTE.white], ['grass', '#6b7340'], ['forest', '#6a5a3c'], ['gravel', '#8b8378'], ['sand', '#cdb98f'], ['rock', '#77736c'], ['water', '#3d6f80']];

export const testPaths: Solid[] = DEV_TOOLS ? LANES.map(([ground, color], i) => (
  { ...solid('box', WEST + (i + 0.5) * WIDE, (NORTH + SOUTH) / 2, GROUND - 0.5, PATH_TOP, WIDE / 2, (SOUTH - NORTH) / 2, color), ground })) : [];

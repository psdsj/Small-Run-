// 关卡大厅：小岛广场南边的房间，后墙上每一关一个大按钮，点一下传送到那一关的正门前。加了新关卡会自动多一个按钮，房间也跟着变宽。
import { inZone, type Zone } from '../levels/level.ts';
import { LEVEL_IDS, type LevelId } from '../levels/sites.ts';
import { PALETTE, type Solid, solid } from './solid.ts';
import { GROUND } from './terrain.ts';

const G = GROUND, { yellow: YELLOW, white: WHITE, floor: FLOOR } = PALETTE;
const GAP = 1.4, HX = Math.max(2.6, LEVEL_IDS.length * GAP / 2 + 0.5); // 相邻按钮的间距；房间宽的一半，量到墙的中线
const FRONT = 19, BACK = 23, MID = (FRONT + BACK) / 2, T = 0.15;
const TOP = G + 3.3, LINTEL = G + 2.6, DOOR = 1.3; // 举着队友也站得直；门洞宽的一半，没有门

export const hallSolids: Solid[] = [];
const add = (...s: Parameters<typeof solid>) => { hallSolids.push(solid(...s)); };
add('box', 0, BACK, G - 0.5, TOP, HX + T, T, WHITE);
for (const s of [-1, 1]) {
  add('box', s * HX, MID, G - 0.5, TOP, T, (BACK - FRONT) / 2, WHITE);
  add('box', s * (HX + T + DOOR) / 2, FRONT, G - 0.5, TOP, (HX + T - DOOR) / 2, T, WHITE);
  add('box', s * (DOOR + 0.03), FRONT, G - 0.5, LINTEL, 0.05, 0.2, YELLOW);
}
add('box', 0, FRONT, LINTEL, TOP, DOOR, T, WHITE);
add('box', 0, FRONT, LINTEL, LINTEL + 0.12, DOOR + 0.08, 0.2, YELLOW);
add('box', 0, MID, TOP, TOP + 0.2, HX + 0.4, (BACK - FRONT) / 2 + 0.4, WHITE);
add('box', 0, MID, G - 0.5, G + 0.1, HX, (BACK - FRONT) / 2, FLOOR);

/** 按钮是一块方形的画，朝 -Z。坐标是外壳表面的中心；面对它们时从左到右是第一关、第二关…… */
export const LEVEL_BUTTON_SIZE = 0.9;
export const LEVEL_BUTTONS: { level: LevelId; x: number; y: number; z: number }[] = LEVEL_IDS.map((level, i) => ({ level, x: ((LEVEL_IDS.length - 1) / 2 - i) * GAP, y: G + 1.5, z: BACK - 0.25 }));
// 外壳嵌到墙的中线：薄片会把撞进来的人从背面挤出去
for (const { x, y, z } of LEVEL_BUTTONS) add('box', x, (z + BACK) / 2, y - LEVEL_BUTTON_SIZE / 2 - 0.06, y + LEVEL_BUTTON_SIZE / 2 + 0.06, LEVEL_BUTTON_SIZE / 2 + 0.06, (BACK - z) / 2, '#26303a');

const HALL: Zone = { x: [-HX, HX], y: [G - 0.5, TOP], z: [FRONT, BACK] };
export const inHall = (p: { x: number; y: number; z: number }) => inZone(HALL, p.x, p.y + 0.1, p.z);
export const HALL_LAMP = { x: 0, y: TOP - 0.4, z: MID - 0.3, ceiling: TOP };

// 第三关「平衡板」的场地：一座台阶通到平台，平台南边是架在球上的迷宫，顶上盖着玻璃，人站在玻璃上。
// 迷宫有三种规格，按人数选用。北边和平台始终不动，变大时往南、往东西两边扩。
import { PALETTE, type Shape, type Solid, solid } from '../../world/solid.ts';
import { GROUND, levelSite } from '../../world/terrain.ts';
import type { LevelLayout } from '../level.ts';
import { ARTS } from './mazes.ts';

const { yellow: YELLOW, white: WHITE, floor: FLOOR, teal: TEAL } = PALETTE;
export const SITE = levelSite('balance');
const G = GROUND, X = SITE.x, Z = SITE.z;

/** 格子边长（米，量到墙的中线）、墙厚的一半。路的净宽是 CELL - 2 × WALL */
export const CELL = 1.2, WALL = 0.06;
const FRAME = 0.25; // 迷宫外圈边框的宽
export const BALL_R = 0.25, HOLE_R = 0.4;

/** 迷宫底面离地多高：最大的一种倾到底时四角也碰不到地 */
const RAISED = 2.6;
export const THICK = 0.7, GLASS = 0.05, BASE = 0.1;       // 迷宫总厚、玻璃厚、底板厚
export const BOTTOM = G + RAISED, TOP = BOTTOM + THICK;   // 水平时底面、玻璃顶面的高度
export const PIVOT_R = 1.5;                               // 支撑的球，下面一截埋在地里
const GAP = 0.3, STEPS = 12, TREAD = 0.35;                // 平台与迷宫之间的缝；台阶数（最后一级是平台）、每级多深
export const DECK = [Z + 0.3 + (STEPS - 1) * TREAD, Z + 0.3 + (STEPS - 1) * TREAD + 2], DECK_X = 4;
/** 迷宫北边的位置，各种规格都一样 */
const NORTH = DECK[1] + GAP;

/** 迷宫的内墙和外框；hx、hz 为半尺寸 */
export type Bar = Shape;
/** 一种规格的迷宫。start、hole、bars、cell 都相对迷宫中心 */
export interface Maze {
  art: string[]; cols: number; rows: number;
  start: { x: number; z: number }; hole: { x: number; z: number };
  /** 最后四根是外框 */
  bars: Bar[];
  hx: number; hz: number;
  /** 中心，也就是支点的水平位置（世界坐标） */
  center: { x: number; z: number };
  /** 贴着护栏站时离中心多远：能站到的最边上 */
  edge: { x: number; z: number };
}
/** 四周的护栏：挡住倒着走、侧着走的人，想下去可以跳过去。北边正对台阶留一个口子，ENTRY 是它宽的一半 */
export const RAIL = { height: 0.9, half: 0.06 }, ENTRY = 2;

/** 格子中心，相对迷宫中心 */
export const cell = (m: { cols: number; rows: number }, col: number, row: number) => ({ x: (col + 0.5 - m.cols / 2) * CELL, z: (row + 0.5 - m.rows / 2) * CELL });

function read(art: string[]): Maze {
  const cols = (art[0].length - 1) / 2, rows = (art.length - 1) / 2, bars: Bar[] = [];
  const find = (mark: string) => { const row = art.findIndex((l) => l.includes(mark)); return cell({ cols, rows }, (art[row].indexOf(mark) - 1) / 2, (row - 1) / 2); };
  for (const across of [true, false]) {
    const lines = across ? rows : cols, length = (across ? cols : rows) * 2 + 1;
    for (let line = 1; line < lines; line++) for (let from = 0; from < length; from++) {
      const wall = (i: number) => (across ? art[line * 2][i] : art[i]?.[line * 2]) === '#';
      if (!wall(from) || wall(from - 1)) continue;
      let to = from;
      while (wall(to + 1)) to++;
      if (to === from) continue; // 只是另一个方向的墙穿过这里
      const mid = ((from + to) / 2 - (length - 1) / 2) * CELL / 2, off = (line - lines / 2) * CELL, half = (to - from) * CELL / 4 + WALL;
      bars.push(across ? { x: mid, z: off, hx: half, hz: WALL } : { x: off, z: mid, hx: WALL, hz: half });
    }
  }
  const hx = cols * CELL / 2 + FRAME, hz = rows * CELL / 2 + FRAME, thick = (FRAME + WALL) / 2; // 外框比最外一圈格子的边再靠里半堵墙，路宽才处处一样
  for (const s of [-1, 1]) bars.push({ x: s * (hx - thick), z: 0, hx: thick, hz }, { x: 0, z: s * (hz - thick), hx, hz: thick });
  const inset = RAIL.half * 2 + 0.25;
  return { art, cols, rows, start: find('o'), hole: find('x'), bars, hx, hz, center: { x: X, z: NORTH + hz }, edge: { x: hx - inset, z: hz - inset } };
}
/** 依次是 2 人、3 人、4 人规格 */
export const MAZES: Maze[] = ARTS.map(read);
/** 这么多人用第几种规格：一个人用 2 人的，多于 4 人用 4 人的 */
export const sizeFor = (people: number) => Math.max(0, Math.min(MAZES.length - 1, people - 2));

/** 每种规格下的位置不同的东西。画面由关卡自己画 */
const resizable = (y0: number, y1: number, shape: (m: Maze) => Shape): Solid => {
  const sizes = MAZES.map(shape), s = sizes[0];
  return { ...solid('box', s.x, s.z, y0, y1, s.hx, s.hz, ''), glass: true, sizes };
};
const tilting = (y0: number, y1: number, shape: (m: Maze) => Shape): Solid => ({ ...resizable(y0, y1, shape), tilt: { gx: 0, gz: 0, bottom: y0, top: y1, ...MAZES[0].center } });
const rail = (shape: (m: Maze) => Shape): Solid => ({ ...tilting(TOP, TOP + RAIL.height, (m) => { const s = shape(m); return { ...s, x: m.center.x + s.x, z: m.center.z + s.z }; }), rail: true });
export const rails: Solid[] = [
  rail((m) => ({ x: 0, z: m.hz - RAIL.half, hx: m.hx, hz: RAIL.half })),
  ...[-1, 1].flatMap((s) => [
    rail((m) => ({ x: s * (m.hx - RAIL.half), z: 0, hx: RAIL.half, hz: m.hz - RAIL.half * 2 })),
    rail((m) => ({ x: s * (m.hx + ENTRY) / 2, z: -m.hz + RAIL.half, hx: (m.hx - ENTRY) / 2, hz: RAIL.half })),
  ]),
];

/** 迷宫底下围一圈玻璃，看得见支撑的球，但走不进去，否则会被压在下面。踩着队友的头跳上去也钻不进去 */
const T = 0.06, FENCE = 0.2, FENCE_TOP = G + 1.7;
export const fences: Solid[] = [
  resizable(G - 0.5, FENCE_TOP, (m) => ({ x: X, z: m.center.z + m.hz + FENCE, hx: m.hx + FENCE + T, hz: T })),
  ...[-1, 1].flatMap((s) => [
    resizable(G - 0.5, FENCE_TOP, (m) => ({ x: X + s * (m.hx + FENCE), z: m.center.z, hx: T, hz: m.hz + FENCE })),
    resizable(G - 0.5, FENCE_TOP, (m) => ({ x: X + s * (DECK_X + m.hx + FENCE + T) / 2, z: NORTH - FENCE, hx: (m.hx + FENCE + T - DECK_X) / 2, hz: T })),
  ]),
];

/** 倾斜的迷宫本身。别的地方只读它的碰撞，倾斜和规格由 LevelHost.setTilt 改 */
export const board: Solid = tilting(BOTTOM, TOP, (m) => ({ ...m.center, hx: m.hx, hz: m.hz }));
Object.assign(board.tilt!, { fixed: rails, around: fences });

const solids: Solid[] = [board, ...rails, ...fences], largest = MAZES.at(-1)!;
const add = (...args: Parameters<typeof solid>) => { solids.push(solid(...args)); };
const middle = (DECK[0] + DECK[1]) / 2;
for (let i = 1; i < STEPS; i++) add('box', X, Z + 0.3 + (i - 0.5) * TREAD, G - 0.5, G + (TOP - G) * i / STEPS, 2, TREAD / 2, i % 2 ? FLOOR : WHITE);
add('box', X, middle, G - 0.5, TOP - 0.1, DECK_X, (DECK[1] - DECK[0]) / 2, WHITE);
add('box', X, middle, TOP - 0.1, TOP, DECK_X, (DECK[1] - DECK[0]) / 2, YELLOW);

/** 灯：东西两侧各一根灯杆，在最大的规格外面，不随规格移动 */
export const LAMPS = [-1, 1].map((s) => ({ x: X + s * (largest.hx + 0.85), y: G + 8, z: NORTH + 11 }));
for (const { x, y, z } of LAMPS) { add('cyl', x, z, G - 0.5, y, 0.09, 0.09, TEAL); add('cyl', x, z, G, G + 0.12, 0.22, 0.22, TEAL); }

/** 重来的按钮：平台西北角的台子上，朝上 */
export const BUTTON = { x: X - DECK_X + 0.5, y: TOP + 0.95, z: DECK[0] + 0.45, r: 0.12 };
add('box', BUTTON.x, BUTTON.z, G, BUTTON.y - 0.02, 0.2, 0.2, TEAL);

/** 有人在这个范围里就算在玩这一关 */
export const AREA = { x: [X - 24, X + 24] as [number, number], y: [G - 5, G + 30] as [number, number], z: [Z - 10, largest.center.z + largest.hz + 8] as [number, number] };

export const balance: LevelLayout = { id: 'balance', solids, walls: [], rooms: [], turnstiles: [], puzzleRooms: [], props: [], boards: [board] };

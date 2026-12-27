// 「摸黑的迷宫」的场地：从北面唯一的入口进门厅，左手（东）是总控室（亮），正前方（南）是迷宫（没有灯）。总控室有地图、码表和答案台，迷宫里有 5 台摩斯机。
import { PALETTE, type Solid, solid } from '../../world/solid.ts';
import { GROUND, levelSite } from '../../world/terrain.ts';
import type { PropSpawn } from '../../world/props.ts';
import { SYMBOLS } from '../fog-glass/symbols.ts';
import type { DoorButton, Hatch, LevelLayout, PuzzleRoom, Rivet, SlidingDoor, Turnstile, Zone } from '../level.ts';

/** 场地原点：总入口那面墙的中点 */
export const SITE = levelSite('maze');
const { x: X, z: Z } = SITE, G = GROUND, { red: RED, blue: BLUE, teal: TEAL, white: WHITE, yellow: YELLOW } = PALETTE;
/** 室内地面；屋顶。独木桥上还要跳得起来 */
export const FLOOR = G + 0.1, ROOF = G + 7.4;
const WEST = X - 13, EAST = X + 13, NORTH = Z, SOUTH = Z + 24;
/** 整关的占地，地图照它定比例 */
export const AREA = { x: [WEST, EAST], z: [NORTH, SOUTH] } as const;
const MID = Z + 6.5;          // 总控室与迷宫之间的墙
const T = 0.15;            // 墙厚的一半
const LINTEL = G + 2.5;
const INK = '#26303a', WALL = '#8c98a0', PLATFORM = '#b9a06a';

const solids: Solid[] = [], walls: Solid[] = [];
const add = (...args: Parameters<typeof solid>) => { const s = solid(...args); solids.push(s); return s; };

/** 平面图上的墙，矩形：地图照这份数据画，所以和真的墙总是一致 */
export const PLAN: { x0: number; z0: number; x1: number; z1: number }[] = [];
type Gap = [from: number, to: number];
/** 一道墙，gaps 是上面的门洞。along：沿 X 还是沿 Z；at：另一个方向的坐标 */
function wall(along: 'x' | 'z', at: number, from: number, to: number, gaps: Gap[] = [], color = WALL) {
  const piece = (a: number, b: number, y0: number) => {
    const c = (a + b) / 2, h = (b - a) / 2;
    walls.push(along === 'x' ? add('box', c, at, y0, ROOF, h, T, color) : add('box', at, c, y0, ROOF, T, h, color));
  };
  let start = from;
  for (const [a, b] of [...gaps, [to, to] as Gap]) {
    if (a > start) { piece(start, a, G - 0.5); PLAN.push(along === 'x' ? { x0: start, x1: a, z0: at - T, z1: at + T } : { x0: at - T, x1: at + T, z0: start, z1: a }); }
    if (b > a) piece(a, b, LINTEL);
    start = b;
  }
}

// ---------- 出入口 ----------
/** 总入口：没有门，一直敞着。门厅西墙的位置 */
export const ENTRANCE = { x: X - 3, hx: 1.2 };
const LOBBY_WEST = X - 6;
/** 总控室的推拉门，在它与门厅之间的墙上；关上就开始解谜 */
export const DOOR: SlidingDoor = { x: X, z: Z + 1.5, hx: 0.05, hz: 0.95, y: G, top: LINTEL, along: 'z', slide: 1, accent: RED };
export const DOOR_BUTTON: DoorButton = { x: X + 0.75, y: G + 1.5, z: NORTH + 0.23, r: 0.09, face: 1 };
/** 迷宫的转门：手里的东西都留在外面，所以带不进手电 */
export const TURNSTILE: Turnstile = { x: X - 2.48, z: MID, hx: 0.95, hz: 0.7, y: G, top: LINTEL, aside: 1, accent: TEAL };

// ---------- 外墙 ----------
const around = (d: { x: number; hx: number }): Gap => [d.x - d.hx, d.x + d.hx];
wall('x', NORTH, LOBBY_WEST - T, EAST + T, [around(ENTRANCE)], WHITE);
wall('z', LOBBY_WEST, NORTH, MID, [], WHITE);
wall('x', MID, WEST - T, EAST + T, [around(TURNSTILE)], '#6f9fc4');
wall('x', SOUTH, WEST - T, EAST + T, [], '#6f9fc4');
wall('z', X, NORTH, MID, [[DOOR.z - DOOR.hz, DOOR.z + DOOR.hz]], '#dc8a5c');
wall('z', EAST, NORTH, SOUTH, [], '#6f9fc4');
wall('z', WEST, MID, SOUTH, [], '#6f9fc4');
add('box', (LOBBY_WEST + EAST) / 2, (NORTH + MID) / 2, ROOF, ROOF + 0.2, (EAST - LOBBY_WEST) / 2 + 0.4, (MID - NORTH) / 2 + 0.4, WHITE);
add('box', X, (MID + SOUTH) / 2, ROOF, ROOF + 0.2, EAST - X + 0.4, (SOUTH - MID) / 2 + 0.15, WHITE);
add('box', (LOBBY_WEST + EAST) / 2, (NORTH + MID) / 2, G - 0.5, FLOOR, (EAST - LOBBY_WEST) / 2 + T, (MID - NORTH) / 2 + T, PALETTE.floor);
add('box', X, (MID + SOUTH) / 2, G - 0.5, FLOOR, EAST - X + T, (SOUTH - MID) / 2 + T, '#6d7479');
for (const s of [-1, 1]) {
  add('box', DOOR.x, DOOR.z + s * (DOOR.hz + 0.03), G - 0.5, LINTEL, 0.2, 0.05, RED);
  add('box', ENTRANCE.x + s * (ENTRANCE.hx + 0.03), NORTH, G - 0.5, LINTEL, 0.05, 0.2, YELLOW);
  add('box', TURNSTILE.x + s * (TURNSTILE.hx + 0.05), MID, G - 0.5, LINTEL, 0.05, TURNSTILE.hz, TEAL);
}
add('box', DOOR.x, DOOR.z, LINTEL, LINTEL + 0.12, 0.2, DOOR.hz + 0.08, RED);
add('box', ENTRANCE.x, NORTH, LINTEL, LINTEL + 0.12, ENTRANCE.hx + 0.08, 0.2, YELLOW);
add('box', TURNSTILE.x, MID, LINTEL, LINTEL + 0.85, TURNSTILE.hx + 0.1, TURNSTILE.hz, TEAL);
add('box', DOOR_BUTTON.x, (NORTH + DOOR_BUTTON.z) / 2, DOOR_BUTTON.y - 0.14, DOOR_BUTTON.y + 0.14, 0.14, (DOOR_BUTTON.z - NORTH) / 2, INK);

// ---------- 迷宫 ----------
/** 路的净宽。人宽 0.5 米：一个人走得顺，两个人并排走不下 */
export const LANE = 0.9;
/**
 * 平面图，上北下南。第 1、3、5… 行的第 1、3、5… 个字符是格子，其余是两格之间：# 是墙，. 是通的，+ 是升降门。外墙不画。
 * 改路线就改这里，再跑 test/maze.test.ts。顶上中间的 3 × 2 格是转门里面的小厅，左上角 4 × 4 格是独木桥大厅，只有这两处比较宽；
 * 顶上靠右的一条和底下的两条是跑酷巷，巷子里的平台在 PLATFORMS 和坡道里。
 */
export const ART = `
.........#.....#.............#.
.......#.#.....#.#####.###.###.
.......#.........#.........#...
.......#.###.###.#.#.###.#.#.##
.......#.....#.....#.#.#...#...
.......#####.#.###.#.#.#.###.#.
...........#.#.......#.........
########.#####.#######.########
.....#.#...#.#.#.....#.#.#.....
.#.#.#.#.#.#.#.#.#.#.#.#.#.###.
.#.....+...#.#...#.....#.....#.
####.#.#.###.#.###.#####.###.#.
.......#.#...#...#...#.........
########.#.#.#.#.#.#.#.#####.##
.........#.#.#.#.#.#...#...#...
############.###.#.#####.#.#.#.
.....#.#...+.........#.........
.#####.#.#.#.#####.#.###.###.##
...........#.......#...........
##.#######.###.#########.######
...........###.................
`.trim().split('\n');
export const COLS = 16, ROWS = 11;
const INNER = { x: WEST + T, z: MID + T }, STEP_X = (EAST - WEST - 2 * T - LANE) / (COLS - 1), STEP_Z = (SOUTH - MID - 2 * T - LANE) / (ROWS - 1);
/** 第几列、第几行的格子的中心 */
export const cell = (col: number, row: number) => ({ x: INNER.x + LANE / 2 + col * STEP_X, z: INNER.z + LANE / 2 + row * STEP_Z });
/** 平面图上第 i 个字符从哪里到哪里 */
const span = (i: number, from: number, step: number): Gap => { const a = from + (i >> 1) * step; return i % 2 ? [a + LANE, a + step] : [a, a + LANE]; };

/** 升降门开多高：比人高 */
const HATCH_TOP = FLOOR + 2;
/** 由总控室按住按钮打开的升降门 */
export const HATCHES: Hatch[] = [];
ART.forEach((line, j) => {
  const [z0, z1] = span(j, INNER.z, STEP_Z);
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '.') continue;
    const start = i, [x0] = span(i, INNER.x, STEP_X), hatch = line[i] === '+';
    while (!hatch && line[i + 1] === '#') i++; // 连着的并成一块
    const x1 = span(i, INNER.x, STEP_X)[1], x = (x0 + x1) / 2, z = (z0 + z1) / 2;
    walls.push(add('box', x, z, hatch ? HATCH_TOP : G - 0.5, ROOF, (x1 - x0) / 2, (z1 - z0) / 2, WALL));
    if (hatch) HATCHES.push({ x, z, hx: 0.06, hz: LANE / 2, y: G, top: HATCH_TOP, accent: YELLOW });
    else PLAN.push({ x0: span(start, INNER.x, STEP_X)[0], x1, z0, z1 });
  }
});

const TOP_LANE = cell(0, 0).z, LOW_LANE = cell(0, ROWS - 1).z;
/** 跑酷巷里的平台。巷子和别的路一样宽；掉下去落在地面上，从坑里的岔路绕回起点 */
export const PLATFORMS: { x: [number, number]; z: number; h: number }[] = [
  // 顶上靠右：连过两个断口，2.8 米和 1.95 米，每次还要跳高 0.6–0.7 米。全速起跳最多约 3.1 米，中间的落脚点只有 0.7 米长
  { x: [X + 4.1, X + 5.1], z: TOP_LANE, h: 1.6 }, { x: [X + 7.9, X + 8.6], z: TOP_LANE, h: 2.2 }, { x: [X + 10.55, X + 11.25], z: TOP_LANE, h: 2.9 },
  // 底下靠左：三级高台，每级高 0.9 米（最多跳 1.03 米），中间两级只有半米宽
  { x: [X - 7.6, X - 7.1], z: LOW_LANE, h: 0.9 }, { x: [X - 9.9, X - 9.4], z: LOW_LANE, h: 1.8 }, { x: [WEST, X - 11.9], z: LOW_LANE, h: 2.7 },
  // 底下靠右：铆钉两头
  { x: [X + 3.05, X + 4.2], z: LOW_LANE, h: 2 }, { x: [X + 11.8, EAST], z: LOW_LANE, h: 3 },
];
for (const { x: [x0, x1], z, h } of PLATFORMS) add('box', (x0 + x1) / 2, z, FLOOR - 0.05, FLOOR + h, (x1 - x0) / 2, LANE / 2, PLATFORM);
// 坡道往 +X 升高，通到各自的第一个平台
for (const { x: [x0, x1], z, h } of [{ x: [X + 1.3, X + 4.1], z: TOP_LANE, h: 1.6 }, { x: [X - 0.35, X + 3.05], z: LOW_LANE, h: 2 }]) add('ramp', (x0 + x1) / 2, z, FLOOR, FLOOR + h, LANE / 2, (x1 - x0) / 2, PLATFORM, -Math.PI / 2);

// ---------- 独木桥大厅 ----------
/** 左上角 4 × 4 格。上坡道，沿西墙跳上三级柱子，走过折成两段的独木桥，最后跳到东墙的平台上。桥要离墙远，不然靠着墙就掉不下去 */
export const HALL = { x: [INNER.x, cell(3, 0).x + LANE / 2], z: [INNER.z, cell(0, 3).z + LANE / 2] } as const;
/** 桥面高度。超过 4 米，摔下去会晕（见 sim.ts 的 DAZE_FALL） */
export const BEAM_H = 4.5;
export const HALL_STEPS: { x: [number, number]; z: [number, number]; h: number }[] = [
  { x: [HALL.x[0], X - 11.95], z: [HALL.z[1] - LANE, HALL.z[1]], h: 2.2 },
  { x: [HALL.x[0], X - 12.2], z: [Z + 9.9, Z + 10.55], h: 3 }, { x: [HALL.x[0], X - 12.2], z: [Z + 8.3, Z + 8.95], h: 3.8 },
  { x: [HALL.x[0], X - 12], z: [HALL.z[0], Z + 7.5], h: BEAM_H },
  { x: [HALL.x[1] - 0.85, HALL.x[1]], z: [cell(0, 1).z - 0.45, cell(0, 1).z + 0.45], h: BEAM_H },
];
for (const { x: [x0, x1], z: [z0, z1], h } of HALL_STEPS) add('box', (x0 + x1) / 2, (z0 + z1) / 2, FLOOR - 0.05, FLOOR + h, (x1 - x0) / 2, (z1 - z0) / 2, PLATFORM);
add('ramp', (HALL.x[1] - LANE + X - 11.95) / 2, HALL.z[1] - LANE / 2, FLOOR, FLOOR + 2.2, LANE / 2, (HALL.x[1] - LANE - X + 11.95) / 2, PLATFORM, Math.PI / 2);
/** 独木桥依次经过的点。第一点搭在起点的平台上，之后每一点都有柱子撑着；最后一点到终点的平台要跳过去 */
export const BEAM: [x: number, z: number][] = [[X - 12.1, Z + 7.35], [X - 10.3, Z + 10], [X - 8.95, Z + 7.7]];
const BEAM_HALF = 0.07; // 桥面宽的一半。脚可以踩出边缘约 0.22 米，所以实际能站的宽度约 0.6 米
BEAM.slice(1).forEach(([x1, z1], i) => {
  const [x0, z0] = BEAM[i], dx = x1 - x0, dz = z1 - z0;
  add('box', (x0 + x1) / 2, (z0 + z1) / 2, FLOOR + BEAM_H - 0.14, FLOOR + BEAM_H, Math.hypot(dx, dz) / 2, BEAM_HALF, YELLOW, Math.atan2(-dz, dx));
  add('cyl', x1, z1, FLOOR - 0.05, FLOOR + BEAM_H, 0.12, 0.12, YELLOW);
});

/** 铆钉：钉在南墙上，一高一低，相邻的站着或挂着都够不到，要跳出去再抓 */
export const RIVETS: Rivet[] = [[5.9, 3.9], [8.4, 4.4], [10.8, 3.9]].map(([x, y]) => ({ x: X + x, y: FLOOR + y, z: SOUTH - T - 0.08, nx: 0, nz: -1 }));

// ---------- 摩斯机 ----------
/** 贴在墙上，坐标是按钮表面的中心，(nx, nz) 为朝向 */
export interface Fixture { x: number; y: number; z: number; nx: number; nz: number }
/** by：这台只闪灯，还是只出声 */
export interface Station extends Fixture { by: 'light' | 'sound' }
const EYE = 1.3, WEST_FACE = WEST + T + 0.12;
export const STATIONS: Station[] = [
  { x: HALL.x[1] - 0.12, y: FLOOR + BEAM_H + EYE, z: cell(0, 1).z, nx: -1, nz: 0, by: 'light' }, // 独木桥之后
  { x: X + 11.08, y: FLOOR + 2.9 + EYE, z: TOP_LANE, nx: -1, nz: 0, by: 'sound' },           // 断口之后
  { x: WEST_FACE, y: FLOOR + EYE, z: cell(0, 4).z, nx: 1, nz: 0, by: 'light' },          // 升降门之后
  { x: WEST_FACE, y: FLOOR + 2.7 + EYE, z: LOW_LANE, nx: 1, nz: 0, by: 'sound' },        // 升降门和高台之后
  { x: EAST - T - 0.12, y: FLOOR + 3 + EYE, z: LOW_LANE, nx: -1, nz: 0, by: 'light' },   // 铆钉之后
];
/** 第几扇升降门 → 挡着第几台摩斯机 */
export const HATCH_STATIONS = [2, 3];
/** 机壳：从墙里一直到表面，薄片会把撞进来的人挤出去 */
const housing = (f: Fixture, half: number, low: number, high: number, depth: number, color: string) =>
  add('box', f.x - f.nx * depth / 2, f.z - f.nz * depth / 2, f.y - low, f.y + high, f.nx ? depth / 2 : half, f.nz ? depth / 2 : half, color);
for (const s of STATIONS) housing(s, 0.24, 0.22, 0.48, 0.27, INK);

// ---------- 升降门的图形 ----------
/** 画在门板的两面，显示总控室要按哪个按钮；跟着门一起升降。这里是门关着时的位置，在门板的两道加强条之间 */
export const SIGN_SIZE = 0.5;
export const SIGNS = HATCHES.flatMap((h, hatch) => [-1, 1].map((side) => ({ hatch, x: h.x + side * (h.hx + 0.012), y: h.y + 1.43, z: h.z, nx: side, nz: 0 })));
/** 总控室西墙上的图形按钮，按住才开 */
export const GLYPHS = 4;
export const GLYPH_BUTTONS = Array.from({ length: GLYPHS }, (_, i) => ({ x: X + 0.25, y: FLOOR + 1.4, z: Z + 4.8 - i * 0.55, nx: 1, nz: 0, r: 0.15 }));
for (const b of GLYPH_BUTTONS) housing(b, 0.22, 0.22, 0.22, 0.25, INK);

// ---------- 总控室 ----------
const DESK = G + 0.9;
export const PLATE_SIZE = 0.3;
const PLATE_R = PLATE_SIZE / 2;
/** 答案槽：在南墙的台子上，面对它（朝 +Z）时从左到右是 -X */
export const SLOTS = [-2, -1, 0, 1, 2].map((i) => ({ x: X + 9.6 - i * 0.52, y: DESK + PLATE_R, z: MID - 0.45, front: MID - 0.7 }));
add('box', X + 9.6, MID - 0.35, G, DESK, 1.4, 0.35, BLUE);
export const DISPLAY = { x: X + 9.6, y: G + 1.85, z: MID - 0.22, w: 0.9, h: 0.6 };
export const SUBMIT = { x: X + 8.85, y: G + 1.6, z: MID - 0.22, r: 0.08 };
for (const [{ x, y, z }, hw, hh] of [[DISPLAY, DISPLAY.w / 2 + 0.04, DISPLAY.h / 2 + 0.04], [SUBMIT, 0.13, 0.13]] as const) add('box', x, (z + MID) / 2, y - hh, y + hh, hw, (MID - z) / 2, INK);
/** 图案板：排在南墙的架子上，图案朝屋里 */
export const PLATES = SYMBOLS.map((_, i): PropSpawn => ({ kind: 'plate', x: X + 5.4 - i * 0.5, y: DESK + PLATE_R, z: MID - 0.4, r: PLATE_R, color: BLUE, symbol: i, yaw: Math.PI }));
add('box', X + 3.4, MID - 0.35, G, DESK, 2.4, 0.35, BLUE);
/** 地图：北墙，朝 +Z，上北下南，和站在它面前时的方向一致 */
export const MAP = { x: X + 8, y: G + 2.15, z: NORTH + 0.23, w: 3.2, h: 3 };
/** 码表：东墙，朝 -X */
export const CHART = { x: EAST - 0.23, y: G + 1.8, z: Z + 3.2, w: 2.6, h: 1.95 };
add('box', MAP.x, (NORTH + MAP.z) / 2, MAP.y - MAP.h / 2 - 0.06, MAP.y + MAP.h / 2 + 0.06, MAP.w / 2 + 0.06, (MAP.z - NORTH) / 2, INK);
add('box', (EAST + CHART.x) / 2, CHART.z, CHART.y - CHART.h / 2 - 0.06, CHART.y + CHART.h / 2 + 0.06, (EAST - CHART.x) / 2, CHART.w / 2 + 0.06, INK);
const STAND = G + 0.85, MIC = { x: X + 6.5, z: Z + 3 };
add('cyl', MIC.x, MIC.z, G, STAND, 0.35, 0.35, RED);
const RADIOS = [[X - 4.3, Z + 6.95], [X - 4.3, Z + 7.55], [X - 0.65, Z + 6.95]] as const;
for (const [x, z] of RADIOS) add('cyl', x, z, G, STAND, 0.22, 0.22, TEAL);

/** 门厅：不隔音，和室外相通 */
export const LOBBY: Zone = { x: [LOBBY_WEST, X], y: [G - 0.5, ROOF + 0.2], z: [NORTH, MID] };
export const CONTROL: Zone = { x: [X, EAST], y: [G - 0.5, ROOF + 0.2], z: [NORTH, MID] };
export const MAZE: Zone = { x: [WEST, EAST], y: [G - 0.5, ROOF + 0.2], z: [MID, SOUTH] };

/** 第二关 GM 的传送点（仅 DEV_TOOLS）：总控室、迷宫入口，然后是各台摩斯机跟前（顺序与 STATIONS 相同） */
export const GM_SPOTS = [{ x: X + 6.5, y: FLOOR, z: Z + 4.6 }, { x: TURNSTILE.x, y: FLOOR, z: Z + 8.2 },
  ...STATIONS.map((s) => ({ x: s.x + s.nx * 0.4, y: s.y - EYE, z: s.z + s.nz * 0.4 }))];

export const puzzleRoom: PuzzleRoom = { rooms: [CONTROL, MAZE], doors: [DOOR], buttons: [DOOR_BUTTON], blocksRadio: false };

export const maze: LevelLayout = {
  id: 'maze', solids, walls, rooms: [], turnstiles: [TURNSTILE], puzzleRooms: [puzzleRoom], hatches: HATCHES, rivets: RIVETS, dark: [MAZE],
  props: [
    ...PLATES,
    { kind: 'mic', x: MIC.x, z: MIC.z, y: STAND + 0.17, r: 0.17, color: RED, net: 'maze' },
    ...RADIOS.map(([x, z]): PropSpawn => ({ kind: 'radio', x, z, y: STAND + 0.15, r: 0.15, color: TEAL, net: 'maze' })),
  ],
};

// 「起雾的玻璃」的场地：A（西，暖色）、B（东，冷色）两个房间，中间的墙上有一块玻璃。A 房有题目，B 房有答案。
import { PALETTE, type Solid, solid } from '../../world/solid.ts';
import { GROUND, levelSite } from '../../world/terrain.ts';
import type { PropSpawn } from '../../world/props.ts';
import { SYMBOLS } from './symbols.ts';
import { type DoorButton, inZone, type LevelLayout, type PuzzleRoom, type SlidingDoor, type Zone } from '../level.ts';

/** 场地原点：两扇门所在的墙的中点，A 房在西、B 房在东 */
export const SITE = levelSite('fog-glass');
const { x: X, z: Z } = SITE, G = GROUND, { red: RED, blue: BLUE, white: WHITE, floor: FLOOR } = PALETTE;
export const GLASS = { x: X, z: Z + 3.55, w: 2, y: G + 0.6, h: 1.9, half: 0.05 }; // 玻璃所在的平面与 X 垂直，w 沿 Z
export const ROOMS = [{ side: -1, wall: '#dc8a5c', accent: RED }, { side: 1, wall: '#6f9fc4', accent: BLUE }] as const;
const TOP = G + 3.3; // 举着队友也站得直
export const ROOF = TOP;
/** 推拉门：中心在原点两侧各 off 米处，hx 为净宽的一半，hz 为门板厚的一半。打开时滑进外侧的墙里 */
export const DOOR = { off: 3, z: Z, hx: 0.95, hz: 0.05, top: G + 2.4 };

// 每间内部 6.5 × 6.8 米；墙厚 0.3，下面是墙的中线
const END = 6.65, NORTH = DOOR.z, SOUTH = Z + 7.1, MID = (NORTH + SOUTH) / 2, DEEP = 3.4; // MID、DEEP：内部纵深的中点与一半

const solids: Solid[] = [];
const add = (...args: Parameters<typeof solid>) => { const s = solid(...args); solids.push(s); return s; };

for (const { side, wall } of ROOMS) {
  add('box', X + side * 3.4, SOUTH, G - 0.5, TOP, 3.4, 0.15, wall);
  add('box', X + side * END, MID, G - 0.5, TOP, 0.15, DEEP, wall);
  add('box', X + side * 1.025, DOOR.z, G - 0.5, TOP, 1.025, 0.15, wall);
  add('box', X + side * 5.375, DOOR.z, G - 0.5, TOP, 1.425, 0.15, wall);
  add('box', X + side * DOOR.off, DOOR.z, DOOR.top, TOP, DOOR.hx, 0.15, wall);
}
add('box', X, MID, G, GLASS.y, 0.15, DEEP, WHITE);
add('box', X, MID, GLASS.y + GLASS.h, TOP, 0.15, DEEP, WHITE);
const beside = (DEEP - GLASS.w / 2) / 2; // 玻璃两侧墙的半宽
for (const s of [-1, 1]) add('box', X, GLASS.z + s * (GLASS.w / 2 + beside), GLASS.y, GLASS.y + GLASS.h, 0.15, beside, WHITE);
add('box', X, GLASS.z, GLASS.y, GLASS.y + GLASS.h, GLASS.half, GLASS.w / 2, '#ffffff').glass = true;
const walls = solids.slice();

add('box', X, MID, TOP, TOP + 0.2, 7, DEEP + 0.5, WHITE);
add('box', X, MID, G - 0.5, G + 0.1, 6.85, DEEP + 0.35, FLOOR);
for (const { side, accent } of ROOMS) {
  const x = X + side * DOOR.off;
  for (const s of [-1, 1]) add('box', x + s * (DOOR.hx + 0.03), DOOR.z, G - 0.5, DOOR.top, 0.05, 0.2, accent); // 门框
  add('box', x, DOOR.z, DOOR.top, DOOR.top + 0.12, DOOR.hx + 0.08, 0.2, accent);
}
/** 门按钮：每间一个，在门内侧、靠玻璃那边的墙上 */
export const DOOR_BUTTONS = ROOMS.map(({ side }): DoorButton => ({ x: X + side * 1.4, y: G + 1.5, z: Z + 0.23, r: 0.09, face: 1 }));
for (const { x, y, z } of DOOR_BUTTONS) add('box', x, (DOOR.z + z) / 2, y - 0.14, y + 0.14, 0.14, (z - DOOR.z) / 2, '#26303a'); // 嵌到墙的中线
// 放道具的台子
const STAND = G + 0.85, stands = { kettle: [X - 5.4, Z + 2.15], cloth: [X - 5.4, Z + 4.95], ice: [X + 5.5, Z + 1.25], lens: [X + 1, Z + 1.65] } as const;
for (const [x, z] of Object.values(stands)) add('cyl', x, z, G, STAND, 0.28, 0.28, x < X ? RED : BLUE);

// ---------- 谜题 ----------
/** 题目屏幕：贴在玻璃上方、朝向 A 房的墙面上，B 房只能看到墙的背面。x 为屏幕表面；面对它时从左到右是 +Z */
export const SCREEN_SIZE = 0.38;
export const SCREENS = [-2, -1, 0, 1, 2].map((i) => ({ x: X - 0.21, y: G + 2.88, z: GLASS.z + i * 0.46 }));
// 外壳一直嵌到墙的中线：薄片会把撞进来的人从背面挤出去，等于穿墙
for (const { x, y, z } of SCREENS) add('box', (x + X) / 2, z, y - SCREEN_SIZE / 2, y + SCREEN_SIZE / 2, (X - x) / 2, SCREEN_SIZE / 2, '#26303a');

export const TILE_SIZE = 0.3;
const DESK = G + 0.9, TILE_R = TILE_SIZE / 2;
/** 答案槽：在 B 房东墙的台子上，面对它时从左到右是 +Z。坐标是牌放好后的中心，front 为台子的正面 */
export const SLOTS = [-2, -1, 0, 1, 2].map((i) => ({ x: X + 6.2, y: DESK + TILE_R, z: MID + i * 0.52, front: X + 5.95 }));
add('box', X + 6.225, MID, G, DESK, 0.275, 1.4, BLUE);
/** 结果显示器和提交按钮：在槽上方的东墙上，朝 -X。x 为外壳表面 */
export const DISPLAY = { x: X + 6.42, y: G + 1.85, z: MID, w: 0.9, h: 0.6 };
export const BUTTON = { x: X + 6.42, y: G + 1.6, z: MID + 0.75, r: 0.08 };
// 和屏幕一样，外壳嵌到墙的中线
for (const [{ x, y, z }, hw, hh] of [[DISPLAY, DISPLAY.w / 2 + 0.04, DISPLAY.h / 2 + 0.04], [BUTTON, 0.13, 0.13]] as const) add('box', (x + X + END) / 2, z, y - hh, y + hh, (X + END - x) / 2, hw, '#26303a');
/** 图案牌：排在 B 房南墙的架子上。这里的位置只是初始值，开局和每次重来时服务器会打乱。yaw 让有图案的一面朝向屋里 */
export const TILES = SYMBOLS.map((_, i): PropSpawn => ({ kind: 'tile', x: X + 1.2 + i * 0.5, y: DESK + TILE_R, z: Z + 6.65, r: TILE_R, color: PALETTE.yellow, symbol: i, yaw: Math.PI }));
add('box', X + 3.2, Z + 6.675, G, DESK, 2.4, 0.275, BLUE);

/** A、B 两间的范围 */
export const ROOM_ZONES = [[X - END, X], [X, X + END]].map((x): Zone => ({ x: x as [number, number], y: [G - 0.5, TOP + 0.2], z: [NORTH, SOUTH] }));
/** 是否在这一关的任一房间里 */
export const inside = (p: { x: number; y: number; z: number }) => ROOM_ZONES.some((r) => inZone(r, p.x, p.y, p.z));

/** 关门开始解谜，见 shared/levels/level.ts 的 PuzzleRoom */
export const puzzleRoom: PuzzleRoom = {
  rooms: ROOM_ZONES, buttons: DOOR_BUTTONS, blocksRadio: true,
  doors: ROOMS.map(({ side, accent }): SlidingDoor => ({ x: X + side * DOOR.off, z: DOOR.z, hx: DOOR.hx, hz: DOOR.hz, top: DOOR.top, y: G, slide: side, accent })),
};

export const fogGlass: LevelLayout = {
  id: 'fog-glass', solids, walls, rooms: [], turnstiles: [], puzzleRooms: [puzzleRoom],
  props: [
    { kind: 'kettle', x: stands.kettle[0], z: stands.kettle[1], r: 0.14, color: '#e4572e', y: STAND + 0.14 },
    { kind: 'cloth', x: stands.cloth[0], z: stands.cloth[1], r: 0.1, color: '#f2c14e', y: STAND + 0.1 },
    { kind: 'ice', x: stands.ice[0], z: stands.ice[1], r: 0.14, color: '#bfe9ff', y: STAND + 0.14 },
    ...TILES,
    { kind: 'lens', x: stands.lens[0], z: stands.lens[1], r: 0.11, color: PALETTE.teal, y: STAND + 0.11 },
  ],
};

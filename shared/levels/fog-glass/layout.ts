// 「起雾的玻璃」的场地：A（西，暖色）、B（东，冷色）两个房间，中间隔着一整面玻璃。
import { PALETTE, type Solid, solid } from '../../world/solid.ts';
import { GROUND } from '../../world/terrain.ts';
import { inZone, type LevelLayout, type Turnstile, type Zone } from '../level.ts';

const G = GROUND, { red: RED, blue: BLUE, white: WHITE, floor: FLOOR } = PALETTE;
export const GLASS = { z: 21, w: 4, y: G + 0.6, h: 1.9, half: 0.05 }; // 玻璃位于 x = 0 平面，w 沿 Z
export const ROOMS = [{ side: -1, wall: '#dc8a5c', accent: RED }, { side: 1, wall: '#6f9fc4', accent: BLUE }] as const;
const TOP = G + 3.3; // 举着队友也站得直
export const ROOF = TOP;
/** 转门：中心在 (±x, z)，hx 为净宽的一半，hz 为纵深的一半 */
export const DOOR = { x: 3, z: GLASS.z - 2.55, hx: 0.95, hz: 0.7, top: G + 2.4 };

const solids: Solid[] = [];
const add = (...args: Parameters<typeof solid>) => { const s = solid(...args); solids.push(s); return s; };

for (const { side, wall } of ROOMS) {
  add('box', side * 2.45, GLASS.z + 2.55, G - 0.5, TOP, 2.45, 0.15, wall);
  add('box', side * 4.75, GLASS.z, G - 0.5, TOP, 0.15, 2.4, wall);
  add('box', side * 1.025, DOOR.z, G - 0.5, TOP, 1.025, 0.15, wall);
  add('box', side * 4.425, DOOR.z, G - 0.5, TOP, 0.475, 0.15, wall);
  add('box', side * DOOR.x, DOOR.z, DOOR.top, TOP, DOOR.hx, 0.15, wall);
}
add('box', 0, GLASS.z, G, GLASS.y, 0.15, 2.4, WHITE);
add('box', 0, GLASS.z, GLASS.y + GLASS.h, TOP, 0.15, 2.4, WHITE);
for (const s of [-1, 1]) add('box', 0, GLASS.z + s * 2.2, GLASS.y, GLASS.y + GLASS.h, 0.15, 0.2, WHITE);
add('box', 0, GLASS.z, GLASS.y, GLASS.y + GLASS.h, GLASS.half, GLASS.w / 2, '#ffffff').glass = true;
const walls = solids.slice();

add('box', 0, GLASS.z, TOP, TOP + 0.2, 5.1, 2.9, WHITE);
add('box', 0, GLASS.z, G - 0.5, G + 0.1, 4.95, 2.75, FLOOR);
for (const { side, accent } of ROOMS) {
  const x = side * DOOR.x;
  for (const s of [-1, 1]) add('box', x + s * (DOOR.hx + 0.03), DOOR.z, G - 0.5, DOOR.top, 0.05, DOOR.hz, accent);
  add('box', x, DOOR.z, DOOR.top, DOOR.top + 0.12, DOOR.hx + 0.08, DOOR.hz, accent);
  add('box', x, DOOR.z, G - 0.5, G + 0.1, DOOR.hx + 0.02, DOOR.hz, FLOOR);
  add('cyl', x, DOOR.z, G, DOOR.top, 0.05, 0.05, WHITE);
}
const STAND = G + 0.85;
for (const { side, accent } of ROOMS) for (const z of side < 0 ? [-1.2, 1.2] : [-1.2]) add('cyl', side * 3.9, GLASS.z + z, G, STAND, 0.28, 0.28, accent);

const rooms = [[-4.75, 0], [0, 4.75]].map((x): Zone => ({ x: x as [number, number], y: [G - 0.5, TOP + 0.2], z: [GLASS.z - 2.55, GLASS.z + 2.55] }));
/** 是否在这一关的任一房间里 */
export const inside = (p: { x: number; y: number; z: number }) => rooms.some((r) => inZone(r, p.x, p.y, p.z));

export const fogGlass: LevelLayout = {
  id: 'fog-glass', solids, walls, rooms,
  turnstiles: ROOMS.map(({ side, accent }): Turnstile => ({ ...DOOR, x: side * DOOR.x, y: G, aside: side < 0 ? 1 : -1, accent })), // 东西放在两扇门之间的那片空地
  props: [
    { kind: 'kettle', x: -3.9, z: GLASS.z - 1.2, r: 0.14, color: '#e4572e', y: STAND + 0.14 }, { kind: 'cloth', x: -3.9, z: GLASS.z + 1.2, r: 0.1, color: '#f2c14e', y: STAND + 0.1 },
    { kind: 'ice', x: 3.9, z: GLASS.z - 1.2, r: 0.14, color: '#bfe9ff', y: STAND + 0.14 },
  ],
};

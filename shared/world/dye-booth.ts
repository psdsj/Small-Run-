// 染色棚：广场西南的小棚子，朝北敞开。靠后墙是一张斜面台子，上面嵌着 30 格颜料，两边的台面上放颜料笔；西墙上有一面全身镜。
import { inZone, type Zone } from '../levels/level.ts';
import { DYES, PER_ROW } from './dyes.ts';
import type { PropSpawn } from './props.ts';
import { PALETTE, type Solid, solid } from './solid.ts';
import { GROUND } from './terrain.ts';

const G = GROUND, X = -12.5, Z = 15, HX = 2, HZ = 1.6, TOP = G + 3.3; // 举着队友也站得直
const { yellow: YELLOW, red: RED, blue: BLUE, teal: TEAL, white: WHITE, floor: FLOOR } = PALETTE;
export const boothSolids: Solid[] = [];
const add = (...s: Parameters<typeof solid>) => { boothSolids.push(solid(...s)); };

add('box', X, Z, G - 0.5, G + 0.1, HX, HZ, FLOOR);
add('box', X, Z + HZ - 0.08, G - 0.5, TOP, HX, 0.08, WHITE);
for (const s of [-1, 1]) {
  add('box', X + s * (HX - 0.08), Z - 0.08, G - 0.5, s < 0 ? TOP : G + 1.3, 0.08, HZ - 0.08, TEAL); // 西墙到顶，挂镜子；东墙矮，从广场看得见里面
  add('cyl', X + s * (HX - 0.08), Z - HZ + 0.08, G - 0.5, TOP, 0.09, 0.09, YELLOW);
}
// 条纹棚顶，后高前低
const STRIPES = 9, HALF = (HX + 0.25) / STRIPES;
for (let i = 0; i < STRIPES; i++) add('ramp', X + (i - (STRIPES - 1) / 2) * HALF * 2, Z - 0.1, TOP, TOP + 0.55, HALF, HZ + 0.3, i % 2 ? WHITE : RED, Math.PI);

// ---------- 镜子 ----------
const FRAME = 0.06, PROUD = 0.03, WALL = X - HX + 0.16; // 边框宽、凸出墙面多少、西墙的内表面
/** 全身镜的镜面：贴在西墙内侧，朝 +X。x 为镜面所在的平面，y、z 为中心 */
export const MIRROR = { x: WALL + PROUD, y: G + 1.25, z: Z - 0.45, w: 1.6, h: 1.98 };
// 边框和镜面是同一块板，嵌到墙的中线：薄片会把撞进来的人从背面挤出去
add('box', (WALL - 0.08 + MIRROR.x) / 2, MIRROR.z, MIRROR.y - MIRROR.h / 2 - FRAME, MIRROR.y + MIRROR.h / 2 + FRAME, (MIRROR.x - WALL + 0.08) / 2, MIRROR.w / 2 + FRAME, YELLOW);

// ---------- 颜料盘 ----------
const LOW = G + 0.72, HIGH = G + 1.17, DEPTH = 0.38, TABLE_X = 1.3, TABLE_Z = Z + 1.06;
add('box', X, TABLE_Z, G, LOW, TABLE_X, DEPTH, TEAL);
add('ramp', X, TABLE_Z, LOW, HIGH, TABLE_X, DEPTH, WHITE, Math.PI);
/** 斜面的中心和倾角（绕 X 轴，靠后墙的一边高） */
export const TRAY = { x: X, y: (LOW + HIGH) / 2, z: TABLE_Z, tilt: Math.atan2(HIGH - LOW, DEPTH * 2) };
export const WELL_R = 0.095;
/** 每格的位置，顺序与 DYES 相同。x 是相对斜面中心的偏移，up 是沿斜面往上的距离。面对它时左边是 +X；纯色在最上面一排 */
export const WELLS = DYES.map((_, i) => ({ x: ((PER_ROW - 1) / 2 - i % PER_ROW) * 0.24, up: (1 - Math.floor(i / PER_ROW)) * 0.27 }));

/** 顶灯，夜里也看得清颜色 */
export const BOOTH_LAMP = { x: X, y: TOP - 0.35, z: Z - 0.1, ceiling: TOP };
const ZONE: Zone = { x: [X - HX, X + HX], y: [G - 0.5, TOP], z: [Z - HZ - 0.3, Z + HZ] };
/** 在棚子里才够得着颜料盘，不能隔着墙伸手 */
export const inBooth = (p: { x: number; y: number; z: number }) => inZone(ZONE, p.x, p.y + 0.1, p.z);

// ---------- 颜料笔 ----------
const SHELF = G + 0.9, SHELF_X = 1.57, R = 0.12;
for (const s of [-1, 1]) add('box', X + s * SHELF_X, TABLE_Z, G, SHELF, 0.27, DEPTH, YELLOW);
export const brushes: PropSpawn[] = [[-1, -1, RED], [-1, 1, YELLOW], [1, -1, BLUE], [1, 1, TEAL]].map(([side, n, color]) => (
  { kind: 'brush', x: X + (side as number) * SHELF_X + (n as number) * 0.13, y: SHELF + R, z: TABLE_Z, r: R, color: color as string, yaw: Math.PI }));

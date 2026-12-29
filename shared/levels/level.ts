// 一个关卡向世界提供的静态内容。只放数据：不要在关卡的 layout.ts 里引用 world/map.ts 或 player/，否则会循环引用。
import type { PropSpawn } from '../world/props.ts';
import type { Solid } from '../world/solid.ts';
import type { LevelId } from './sites.ts';

/** 开服时选的参与人数，决定各关的规格；4 表示 4 人及以上 */
export type Party = 2 | 3 | 4;
/** 省略则为 2 人；不认识的返回 null */
export const parseParty = (v: string | undefined): Party | null => ([2, 3, 4] as const).find((n) => String(n) === (v || '2')) ?? null;

/** 轴对齐的长方体区域 */
export interface Zone { x: [number, number]; y: [number, number]; z: [number, number] }
export const inZone = (r: Zone, x: number, y: number, z: number) =>
  x >= r.x[0] && x < r.x[1] && y > r.y[0] && y < r.y[1] && z > r.z[0] && z < r.z[1];

/** 转门：平时挡路，对着它按抓取键就到另一侧（沿 Z 方向）；进出都要卸下手里的东西。 */
export interface Turnstile {
  x: number; z: number;
  hx: number; hz: number;  // 净宽、纵深的一半
  y: number; top: number;  // 地面、门楣的高度
  aside: -1 | 1;           // 卸下的东西放在门的哪一边（X 方向），那里要有空地
  accent: string;
}

/** 推拉门：滑进旁边的墙里，平时开着。那一侧的墙要比门宽，且比门板厚。 */
export interface SlidingDoor {
  x: number; z: number;
  hx: number; hz: number;  // 门洞宽、门板厚的一半；沿 Z 滑的反过来
  y: number; top: number;
  along?: 'z';             // 门装在与 Z 平行的墙上，沿 Z 滑；省略则沿 X
  slide: -1 | 1;           // 打开时往 X（或 Z）的哪一侧滑
  accent: string;
}
/** 门按钮：贴在与 X 平行的墙上，face 为朝向（Z 方向）。坐标是外壳表面的中心 */
export interface DoorButton { x: number; y: number; z: number; r: number; face: -1 | 1 }

/**
 * 解谜房：一组房间共用一个开关状态。平时门都开着，随意进出；
 * 在任一间里按门按钮，门全部关上，解谜开始；再按一次全部打开，解谜中止。
 * 关门时，跑到别处的本关道具回到原位；关着的时候里面没人了，会自动打开。
 */
export interface PuzzleRoom {
  /** 关门后互相隔音，与外面也隔音；开着时声音照常传播 */
  rooms: Zone[];
  doors: SlidingDoor[];
  /** 每间至少一个，否则里面的人出不来；有别的出口（如转门）的那间可以没有 */
  buttons: DoorButton[];
  /** 关门后是否连对讲机也不通。为 false 时只隔绝直接说话 */
  blocksRadio: boolean;
}
/** 门滑动用时（秒）。期间按钮按不动，免得两个人同时按，刚关上又打开 */
export const SLIDE_SECONDS = 0.6;

/** 升降门：由关卡的规则开关，平时关着，打开时升进上方的墙里。沿 X 或 Z 放都可以 */
export interface Hatch {
  x: number; z: number;
  hx: number; hz: number;
  y: number; top: number;
  accent: string;
}

/** 铆钉：墙上可以抓住挂着的东西，见 shared/player/rivet.ts。(nx, nz) 是墙面朝外的方向 */
export interface Rivet { x: number; y: number; z: number; nx: number; nz: number }

export interface LevelLayout {
  id: LevelId;
  /** 全部实体，含 walls */
  solids: Solid[];
  /** 不能隔着它伸手抓东西的墙；不能旋转 */
  walls: Solid[];
  turnstiles: Turnstile[];
  puzzleRooms: PuzzleRoom[];
  /** 一直隔音的房间：不同房间之间、室内外之间，语音、对讲机和文字聊天都不通 */
  rooms: Zone[];
  props: PropSpawn[];
  hatches?: Hatch[];
  rivets?: Rivet[];
  /** 会倾斜的板：solids 里带 tilt 字段的那几个，由关卡的规则改变倾斜。人能站在上面跟着动；底下要围起来，不能让人进去 */
  boards?: Solid[];
  /** 没有光源的区域：人在里面时，日光、天光都照不进来，只剩极弱的环境光（client/src/world/lighting.ts 的 darkAmbient） */
  dark?: Zone[];
}

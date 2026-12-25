// 一个关卡向世界提供的静态内容。只放数据：不要在关卡的 layout.ts 里引用 world/map.ts 或 player/，否则会循环引用。
import type { PropSpawn } from '../world/props.ts';
import type { Solid } from '../world/solid.ts';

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

export interface LevelLayout {
  id: string;
  /** 全部实体，含 walls */
  solids: Solid[];
  /** 不能隔着它伸手抓东西的墙；不能旋转 */
  walls: Solid[];
  turnstiles: Turnstile[];
  /** 隔音房间：不同房间之间、室内外之间，语音、对讲机和文字聊天都不通 */
  rooms: Zone[];
  props: PropSpawn[];
}

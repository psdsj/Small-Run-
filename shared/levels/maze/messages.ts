// 这一关自己的消息，由 shared/protocol.ts 并入总的消息定义。
import type { MazeState } from './puzzle.ts';

/** 第二关 GM，仅 DEV_TOOLS 时有效。start：不用关门就开局，总控室没人也不中止；hatch：强制打开或放开第 i 扇升降门；go：把自己传送到 GM_SPOTS 的第 i 处 */
export type MazeClientMsg = { t: 'maze-gm'; act: 'start' | 'stop' } | { t: 'maze-gm'; act: 'hatch' | 'go'; i: number };

export type MazeServerMsg =
  /** 状态，变化时发送。chart、order、glyphs 见 puzzle.ts 的 Question，没在解谜时为 null；answer 不发给客户端。pressed：正被按住的图形按钮。solo、forced：GM 直接开的局、GM 强制打开的升降门 */
  | { t: 'maze'; state: MazeState; face: number; filled: boolean[]; chart: number[] | null; order: number[] | null; glyphs: number[] | null; pressed: number[]; solo: boolean; forced: number[] }
  | { t: 'morse'; station: number; code: number }  // 有人按下了摩斯机，开始播放
  | { t: 'plated'; slot: number };                 // 有人刚把板放进了第几个槽，只用来播放声音

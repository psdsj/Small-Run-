// 这一关自己的消息，由 shared/protocol.ts 并入总的消息定义。
import type { GlassConfig } from './config.ts';
import type { Stroke } from './pane.ts';
import type { PuzzleState } from './puzzle.ts';

export type FogGlassClientMsg =
  | { t: 'tune'; key: string; value: number }  // 调参数，仅 DEV_TOOLS 时有效
  | { t: 'fog' };                              // 立即起雾，仅 DEV_TOOLS 时有效

export type FogGlassServerMsg =
  | { t: 'pane'; ink: string }                                                 // 进房间时、测试用的立即起雾之后：玻璃上全部的笔迹
  | { t: 'film'; film: string; hot: boolean; cold: boolean; hold: number } // 起雾的程度，变化时 10Hz
  | { t: 'config'; config: GlassConfig }                                       // 当前的参数
  | { t: 'puzzle'; question: number[] | null; filled: boolean[]; state: PuzzleState; face: number } // 谜题，变化时发送。抽题时 question 先为 null，屏幕该停下了才有。face：出结果前正在显示第几个表情
  | { t: 'placed'; slot: number }                                              // 有人刚把牌放进了第几个槽，只用来播放声音
  | { t: 'ink'; s: Stroke[] };                                                // 新的笔画与擦拭

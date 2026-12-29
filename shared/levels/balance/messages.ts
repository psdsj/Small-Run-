// 这一关自己的消息，由 shared/protocol.ts 并入总的消息定义。迷宫的倾斜在快照里，见 protocol.ts 的 tilt。
import type { BalanceConfig } from './config.ts';

export type BalanceClientMsg =
  | { t: 'balance-tune'; key: string; value: number }  // 调参数，仅 DEV_TOOLS 时有效
  | { t: 'balance-reset' };                            // 小球回到起点，仅 DEV_TOOLS 时有效

export type BalanceServerMsg =
  | { t: 'balance'; x: number; z: number; solved: boolean; size: number }  // 小球的位置（相对迷宫中心）和迷宫的规格，变化时 30Hz
  | { t: 'balance-config'; config: BalanceConfig }           // 当前的参数
  | { t: 'balance-hit'; speed: number }                      // 小球撞了墙，只用来播放声音
  | { t: 'balance-press' };                                  // 有人按了重来的按钮，只用来播放动画和声音

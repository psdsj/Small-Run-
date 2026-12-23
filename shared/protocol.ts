// 客户端与服务器之间的消息定义。改动不兼容时递增 PROTOCOL_VERSION。
import type { Stroke } from './glass.ts';
import type { GlassConfig } from './glass-config.ts';
import type { Command, PlayerState } from './sim.ts';

export const PROTOCOL_VERSION = 7;
export const MAX_PLAYERS = 12;
export const MAX_CHAT = 100;
export const SNAPSHOT_EVERY = 2; // 每 2 个模拟 tick 发一次快照 = 30Hz
export const COLORS = [
  '#e4572e', '#f3a712', '#f6d55c', '#7fb069', '#2a9d8f', '#4ea5d9',
  '#3d5a98', '#8d6cab', '#d66ba0', '#8c5e45', '#f1ede4', '#3b3b46',
];

/** bot：模拟玩家 */
export interface RosterEntry { id: number; name: string; color: number; bot?: true }

/** [seq, buttons, mx, mz, yaw, pitch] */
export type WireCommand = [number, number, number, number, number, number];
/** [id, x, y, z, yaw, pitch, height, buttons, grounded, ride, held, holding, lift] */
export type WirePlayer = [number, number, number, number, number, number, number, number, 0 | 1, number, number, number, number];
/** [id, x, y, z, holder, yaw, on]。on：手电亮着，或对讲机正在发话 */
export type WireProp = [number, number, number, number, number, number, 0 | 1];

export type ClientMsg =
  | { t: 'hello'; v: number; name: string; color: number; room: string | null; token: string | null }
  | { t: 'c'; c: WireCommand[] }
  | { t: 'chat'; text: string }
  | { t: 'travel'; to: number }                                                // 前往某个环境，序号见 shared/terrain.ts
  | { t: 'bots'; on: boolean }                                                 // 放入或移走模拟玩家
  | { t: 'rtc'; to: number; data: unknown }
  | { t: 'tune'; key: string; value: number } // 调第一关的参数，仅开发模式有效
  | { t: 'ping'; n: number };

export type ErrorCode = 'version' | 'no-room' | 'full' | 'bad-request' | 'replaced';

export type ServerMsg =
  | { t: 'welcome'; id: number; room: string; token: string; ice: unknown[]; invite: string | null; tunable: boolean }
  | { t: 'error'; code: ErrorCode }
  | { t: 'roster'; players: RosterEntry[] }
  | { t: 's'; time: number; ack: number; you: PlayerState; p: WirePlayer[]; b: WireProp[]; day: number }
  | { t: 'chat'; id: number; text: string }
  | { t: 'pane'; ink: string }                                                 // 进房间时：玻璃上已有的笔迹
  | { t: 'film'; film: string; ready: boolean; hot: boolean; cold: boolean; hold: number } // 起雾的程度，变化时 10Hz
  | { t: 'config'; config: GlassConfig }                                       // 第一关当前的参数
  | { t: 'ink'; s: Stroke[] }                                                  // 新的笔画与擦拭
  | { t: 'rtc'; from: number; data: unknown }
  | { t: 'pong'; n: number };

export const packCommand = (c: Command): WireCommand => [c.seq, c.buttons, c.mx, c.mz, c.yaw, c.pitch];

/** 校验来自网络的指令；非法则返回 null。 */
export function unpackCommand(w: unknown): Command | null {
  if (!Array.isArray(w) || w.length !== 6 || !w.every(Number.isFinite)) return null;
  const [seq, buttons, mx, mz, yaw, pitch] = w as WireCommand;
  const clamp = (v: number, m: number) => Math.max(-m, Math.min(m, v));
  return { seq, buttons: buttons & 0xff, mx: clamp(mx, 1), mz: clamp(mz, 1), yaw, pitch: clamp(pitch, 1.55) };
}

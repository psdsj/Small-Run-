// 客户端与服务器之间的消息定义。改动不兼容时递增 PROTOCOL_VERSION。
import type { FogGlassClientMsg, FogGlassServerMsg } from './levels/fog-glass/messages.ts';
import type { Command, PlayerState } from './player/sim.ts';

export const PROTOCOL_VERSION = 13;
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

/** 各关卡自己的消息，用 | 并入。所有消息的 t 不能重名。 */
export type LevelClientMsg = FogGlassClientMsg;
export type LevelServerMsg = FogGlassServerMsg;

export type ClientMsg =
  | LevelClientMsg
  | { t: 'hello'; v: number; name: string; color: number; room: string | null; token: string | null }
  | { t: 'c'; c: WireCommand[] }
  | { t: 'chat'; text: string }
  | { t: 'travel'; to: number }                                                // 前往某个环境，序号见 shared/world/terrain.ts
  | { t: 'bots'; on: boolean }                                                 // 放入或移走模拟玩家，仅 DEV_TOOLS 时有效
  | { t: 'rtc'; to: number; data: unknown }
  | { t: 'ping'; n: number };

export type ErrorCode = 'version' | 'no-room' | 'full' | 'bad-request' | 'replaced';

export type ServerMsg =
  | LevelServerMsg
  | { t: 'welcome'; id: number; room: string; token: string; ice: unknown[]; invite: string | null; tunable: boolean }
  | { t: 'error'; code: ErrorCode }
  | { t: 'roster'; players: RosterEntry[] }
  | { t: 's'; time: number; ack: number; you: PlayerState; p: WirePlayer[]; b: WireProp[]; day: number }
  | { t: 'chat'; id: number; text: string }
  | { t: 'spin'; door: number }                                                // 有人穿过了转门，door 是它在 turnstiles 里的序号
  | { t: 'doors'; shut: number[] }                                               // 关着门的解谜房，puzzleRooms 里的序号。刚进来时和变化时发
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

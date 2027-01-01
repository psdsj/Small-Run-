// 客户端与服务器之间的消息定义。改动不兼容时递增 PROTOCOL_VERSION。
import type { BalanceClientMsg, BalanceServerMsg } from './levels/balance/messages.ts';
import type { FogGlassClientMsg, FogGlassServerMsg } from './levels/fog-glass/messages.ts';
import type { MazeClientMsg, MazeServerMsg } from './levels/maze/messages.ts';
import { DEV_TOOLS } from './flags.ts';
import type { Note } from './notes.ts';
import type { AllValues, PanelId } from './panels.ts';
import { Btn, type Command, type PlayerState } from './player/sim.ts';
import type { Look } from './world/dyes.ts';

export const PROTOCOL_VERSION = 21;
export const MAX_PLAYERS = 12;
export const MAX_CHAT = 100;
export const SNAPSHOT_EVERY = 2; // 每 2 个模拟 tick 发一次快照 = 30Hz

/** bot：模拟玩家 */
export interface RosterEntry { id: number; name: string; look: Look; bot?: true }

/** [seq, buttons, mx, mz, yaw, pitch] */
export type WireCommand = [number, number, number, number, number, number];
/** [id, x, y, z, yaw, pitch, height, buttons, grounded, ride, held, holding, lift]。grounded：2 = 挂在铆钉上 */
export type WirePlayer = [number, number, number, number, number, number, number, number, 0 | 1 | 2, number, number, number, number];
/** [id, x, y, z, holder, yaw, state]。state：手电亮着、对讲机正在发话时为 1；颜料笔是蘸着的颜料编号；其余为 0 */
export type WireProp = [number, number, number, number, number, number, number];

/** 各关卡自己的消息，用 | 并入。所有消息的 t 不能重名。 */
export type LevelClientMsg = FogGlassClientMsg | MazeClientMsg | BalanceClientMsg;
export type LevelServerMsg = FogGlassServerMsg | MazeServerMsg | BalanceServerMsg;

export type ClientMsg =
  | LevelClientMsg
  | { t: 'hello'; v: number; name: string; room: string | null; token: string | null }
  | { t: 'c'; c: WireCommand[] }
  | { t: 'chat'; text: string }
  | { t: 'travel'; to: number }                                                // 前往某个环境，序号见 shared/world/terrain.ts
  | { t: 'bots'; on: boolean }                                                 // 放入或移走模拟玩家，仅 DEV_TOOLS 时有效
  | { t: 'save-tuning'; panel: PanelId; values: Record<string, number> }        // 把一个参数面板的值存成默认值，仅 DEV_TOOLS 时有效
  | { t: 'note'; id: number; note: Note | null }                               // 大地图的图钉：id 为 0 是新增，note 为 null 是删除，仅 DEV_TOOLS 时有效
  | { t: 'goto'; x: number; z: number }                                        // 从大地图传送到世界坐标某处，仅 DEV_TOOLS 时有效
  | { t: 'rtc'; to: number; data: unknown }
  | { t: 'ping'; n: number };

export type ErrorCode = 'version' | 'no-room' | 'full' | 'bad-request' | 'replaced';

export type ServerMsg =
  | LevelServerMsg
  | { t: 'welcome'; id: number; room: string; token: string; ice: unknown[]; invite: string | null; tunable: boolean }
  | { t: 'error'; code: ErrorCode }
  | { t: 'roster'; players: RosterEntry[] }
  /** tilt：各块倾斜的板的 gx、gz、size，依次排开，顺序同 map.ts 的 boards。放在快照里，才与 you 的高度是同一时刻的 */
  | { t: 's'; time: number; ack: number; you: PlayerState; p: WirePlayer[]; b: WireProp[]; tilt: number[]; day: number }
  | { t: 'defaults'; values: AllValues }                                        // 各参数面板的默认值，含保存过的。刚进来时和有人保存后发
  | { t: 'saved'; panel: PanelId; ok: boolean }                                 // 回复 save-tuning
  | { t: 'notes'; notes: Note[] }                                               // 大地图的全部图钉，仅 DEV_TOOLS。刚进来时和有人改动后发
  | { t: 'chat'; id: number; text: string }
  | { t: 'spin'; door: number }                                                // 有人穿过了转门，door 是它在 turnstiles 里的序号
  | { t: 'warp'; level: number }                                                // 有人在关卡大厅按了第几关的按钮，只用来播放动画和声音
  | { t: 'doors'; shut: number[] }                                               // 关着门的解谜房，puzzleRooms 里的序号。刚进来时和变化时发
  | { t: 'hatches'; open: number[] }                                             // 开着的升降门，hatches 里的序号。刚进来时和变化时发
  | { t: 'rtc'; from: number; data: unknown }
  | { t: 'pong'; n: number };

export const packCommand = (c: Command): WireCommand => [c.seq, c.buttons, c.mx, c.mz, c.yaw, c.pitch];

/** 校验来自网络的指令；非法则返回 null。 */
export function unpackCommand(w: unknown): Command | null {
  if (!Array.isArray(w) || w.length !== 6 || !w.every(Number.isFinite)) return null;
  const [seq, buttons, mx, mz, yaw, pitch] = w as WireCommand;
  const clamp = (v: number, m: number) => Math.max(-m, Math.min(m, v));
  // 飞行现在是测试功能；以后开放给玩家，去掉这里的判断和 input.ts 里的那一处
  return { seq, buttons: buttons & (DEV_TOOLS ? 0xff | Btn.Fly : 0xff), mx: clamp(mx, 1), mz: clamp(mz, 1), yaw, pitch: clamp(pitch, 1.55) };
}

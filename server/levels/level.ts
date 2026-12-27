// 房间与关卡之间的接口。每个房间为每一关各建一个实例，关卡的状态都放在实例里。
import type { Hatch, PuzzleRoom } from '../../shared/levels/level.ts';
import type { Command, PlayerState } from '../../shared/player/sim.ts';
import type { LevelClientMsg, LevelServerMsg } from '../../shared/protocol.ts';
import type { LiveProp } from '../props.ts';

/** 房间提供给关卡的东西 */
export interface LevelHost {
  props: LiveProp[];
  /** 即 DEV_TOOLS：允许玩家实时调参 */
  tunable: boolean;
  broadcast(msg: LevelServerMsg): void;
  /** 开关本关的升降门；没有变化时什么也不做。不能在构造函数里调用 */
  setHatch(hatch: Hatch, open: boolean): void;
  isHatchOpen(hatch: Hatch): boolean;
  /** 把玩家传送到某处，手里的东西留在原处 */
  teleport(id: number, to: { x: number; y: number; z: number }): void;
}

export interface LevelRun {
  /** 有人加入或重连：把当前状态发给他 */
  welcome(send: (msg: LevelServerMsg) => void): void;
  /** 收到 p 发来的关卡消息。内容来自网络，要自行校验；不属于本关的直接忽略 */
  receive(msg: LevelClientMsg, p: { id: number; state: PlayerState }): void;
  /**
   * 玩家按下左键，手里可能拿着东西。指着本关的机关就处理掉并返回 true，不再用来抓取或使用工具。
   * 能处理的地方，客户端的 canUse 必须同样返回 true，准星才会亮：两边用 shared/ 里的同一个函数判断。
   */
  use(p: { id: number; state: PlayerState }, cmd: Command): boolean;
  /** 某个玩家执行完一条指令之后。一个 tick 内可能执行零到两条 */
  step(p: { id: number; state: PlayerState }, cmd: Command): void;
  /** 每个 tick 一次，在所有玩家和物品都移动之后。n：第几个 tick，用来控制发消息的频率 */
  tick(n: number): void;
  /** 某个解谜房的门关上（开始解谜）或打开（中止）。不属于本关的忽略 */
  doors(room: PuzzleRoom, shut: boolean): void;
  /** 玩家离场或去了别的环境：清掉为他保存的东西。id 之后会分给别人 */
  forget(id: number): void;
}

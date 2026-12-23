// 房间与关卡之间的接口。每个房间为每一关各建一个实例，关卡的状态都放在实例里。
import type { Command, PlayerState } from '../../shared/player/sim.ts';
import type { LevelClientMsg, LevelServerMsg } from '../../shared/protocol.ts';
import type { LiveProp } from '../props.ts';

/** 房间提供给关卡的东西 */
export interface LevelHost {
  props: LiveProp[];
  /** 即 DEV_TOOLS：允许玩家实时调参 */
  tunable: boolean;
  broadcast(msg: LevelServerMsg): void;
}

export interface LevelRun {
  /** 有人加入或重连：把当前状态发给他 */
  welcome(send: (msg: LevelServerMsg) => void): void;
  /** 收到关卡消息。内容来自网络，要自行校验；不属于本关的直接忽略 */
  receive(msg: LevelClientMsg): void;
  /** 某个玩家执行完一条指令之后。一个 tick 内可能执行零到两条 */
  step(p: { id: number; state: PlayerState }, cmd: Command): void;
  /** 每个 tick 一次，在所有玩家和物品都移动之后。n：第几个 tick，用来控制发消息的频率 */
  tick(n: number): void;
  /** 玩家离场或去了别的环境：清掉为他保存的东西。id 之后会分给别人 */
  forget(id: number): void;
}

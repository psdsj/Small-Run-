// 主循环与关卡画面之间的接口。
import type * as THREE from 'three';
import type { PropKind } from '../../../shared/world/props.ts';
import type { Tilt } from '../../../shared/world/map.ts';
import type { View } from '../net/session.ts';
import type { SoundList } from '../sound-preview.ts';
import type { LevelClientMsg, LevelServerMsg } from '../../../shared/protocol.ts';

export interface LevelContext {
  scene: THREE.Scene;
  send(msg: LevelClientMsg): void;
  /** 在某处播放一段音效（单声道，SOUND_RATE 采样率）。随距离衰减、分左右，隔音房间之间听不到 */
  sound(samples: Float32Array<ArrayBuffer>, at: { x: number; y: number; z: number }, volume: number): void;
  /** 调参面板（F2）里留给关卡参数的那一页；没有测试功能时为 null */
  tuning: HTMLElement | null;
  /** 调参面板里“第二关 GM”那一页；没有测试功能时为 null */
  gm: HTMLElement | null;
  /** 调参面板里“第三关参数”那一页；没有测试功能时为 null */
  balance: HTMLElement | null;
}

/** 每帧交给关卡的信息 */
export interface FrameInfo {
  /** 自己在没有光源的区域里（见 LevelLayout.dark）。点光源会透过墙，这时要关掉外面的灯 */
  dark: boolean;
  me: View | null;
  players: readonly View[];
  /** 第几扇升降门开着，序号是 map.ts 的 hatches 里的 */
  isOpen(hatch: number): boolean;
  /** 它的门板此刻升起了多高（米） */
  lift(hatch: number): number;
  /** 各块倾斜的板此刻的倾斜，顺序同 map.ts 的 boards。30Hz 更新，画的时候要自己抹平 */
  tilts: readonly Tilt[];
}

export interface LevelView {
  /** 本关的音效，给 DEV_TOOLS 的音效预览面板列出来；没有测试功能时留空 */
  sounds?: { title: string; list: SoundList };
  /** 收到关卡消息；不属于本关的直接忽略 */
  receive(msg: LevelServerMsg): void;
  /** 准星指着的地方能不能用左键互动，能就点亮准星。held：手里的物品。抓取由主循环判断，不用管 */
  canUse(me: View, held: PropKind | null): boolean;
  /** 每帧一次。night：夜晚的程度，0–1 */
  update(dt: number, night: number, frame: FrameInfo): void;
}

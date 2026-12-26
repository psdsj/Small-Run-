// 主循环与关卡画面之间的接口。
import type * as THREE from 'three';
import type { PropKind } from '../../../shared/world/props.ts';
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
}

export interface LevelView {
  /** 本关的音效，给 DEV_TOOLS 的音效预览面板列出来；没有测试功能时留空 */
  sounds?: { title: string; list: SoundList };
  /** 收到关卡消息；不属于本关的直接忽略 */
  receive(msg: LevelServerMsg): void;
  /** 准星指着的地方能不能用左键互动，能就点亮准星。held：手里的物品。抓取由主循环判断，不用管 */
  canUse(me: View, held: PropKind | null): boolean;
  /** 每帧一次。night：夜晚的程度，0–1 */
  update(dt: number, night: number): void;
}

// 主循环与关卡画面之间的接口。
import type * as THREE from 'three';
import type { LevelClientMsg, LevelServerMsg } from '../../../shared/protocol.ts';

export interface LevelContext {
  scene: THREE.Scene;
  send(msg: LevelClientMsg): void;
  /** F4 调参面板的容器；没有测试功能时为 null */
  tuning: HTMLElement | null;
}

export interface LevelView {
  /** 收到关卡消息；不属于本关的直接忽略 */
  receive(msg: LevelServerMsg): void;
  /** 每帧一次。night：夜晚的程度，0–1 */
  update(dt: number, night: number): void;
}

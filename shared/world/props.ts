/** 可抓取的物品。r 是碰撞球半径；都用双手拿。y 为放在台子上时的球心高度，省略则放在地面。symbol：图案牌上的图案；tile 要透过透镜才看得见，plate 直接看得见。yaw：摆放时的朝向，默认 0。 */
export type PropKind = 'ball' | 'torch' | 'radio' | 'kettle' | 'ice' | 'cloth' | 'tile' | 'lens' | 'brush' | 'plate' | 'mic';
export interface PropSpawn { kind: PropKind; x: number; z: number; r: number; color: string; y?: number; symbol?: number; yaw?: number;
  /** 对讲机的专用频道。同一频道里只有一台广播器（mic）：它说的话传到所有对讲机，对讲机说的只传给它，对讲机之间不通。省略则是普通对讲机，互相都能听到 */
  net?: string;
}

export const isRadio = (kind: PropKind) => kind === 'radio' || kind === 'mic';
/** 对着 from 说话时，to 会不会出声。没有算上解谜房的屏蔽，见 map.ts 的 radioRoomAt */
export const hears = (from: PropSpawn, to: PropSpawn) => from !== to && isRadio(from.kind) && isRadio(to.kind) && from.net === to.net && (!from.net || from.kind !== to.kind);

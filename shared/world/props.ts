/** 可抓取的物品。r 是碰撞球半径；除球以外都是单手拿的工具。y 为放在台子上时的球心高度，省略则放在地面。 */
export type PropKind = 'ball' | 'torch' | 'radio' | 'kettle' | 'ice' | 'cloth';
export interface PropSpawn { kind: PropKind; x: number; z: number; r: number; color: string; y?: number }

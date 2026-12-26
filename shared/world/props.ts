/** 可抓取的物品。r 是碰撞球半径；都用双手拿。y 为放在台子上时的球心高度，省略则放在地面。symbol：图案牌上的图案。yaw：摆放时的朝向，默认 0。 */
export type PropKind = 'ball' | 'torch' | 'radio' | 'kettle' | 'ice' | 'cloth' | 'tile' | 'lens' | 'brush';
export interface PropSpawn { kind: PropKind; x: number; z: number; r: number; color: string; y?: number; symbol?: number; yaw?: number }

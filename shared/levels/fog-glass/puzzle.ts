// 谜题：A 房玻璃上方 5 块屏幕显示题目，B 房的人把对应的图案牌按同样的顺序放进 5 个槽。
// 这里只有状态和判定，不含随机数；出题由服务器传入。
import { SLOTS, TILES } from './layout.ts';

/** open：还没放满，或没有题目可对照；wrong：放满了但不对；solved：完成 */
export type PuzzleState = 'open' | 'wrong' | 'solved';

/** 牌的中心离槽多近会被吸进去：水平、竖直（米） */
const SNAP = 0.32;
const SNAP_Y = 0.4;

/** 判定需要的牌的信息。symbol 为图案编号 */
export interface Tile { id: number; x: number; y: number; z: number; holder: number; symbol: number }

export class Puzzle {
  /** 从左到右的图案编号。A 房没人时没有题目，屏幕是黑的 */
  question: number[] | null = null;
  /** 各槽里牌的物品编号，0 = 空 */
  slots: number[] = SLOTS.map(() => 0);
  state: PuzzleState = 'open';

  /** 让放在槽边的牌入槽、被拿走的离槽。返回需要固定在槽里的牌，以及被新牌顶替、要送回架子的牌。 */
  dock(tiles: Tile[]) {
    const loose = new Map(tiles.filter((t) => !t.holder).map((t) => [t.id, t]));
    this.slots = this.slots.map((id) => (loose.has(id) ? id : 0));
    for (const id of this.slots) loose.delete(id);
    const ejected: number[] = [];
    for (const t of loose.values()) {
      let best = -1, near = SNAP;
      SLOTS.forEach((s, i) => {
        const d = Math.hypot(t.x - s.x, t.z - s.z);
        if (d < near && Math.abs(t.y - s.y) < SNAP_Y) { best = i; near = d; }
      });
      if (best < 0) continue;
      if (this.slots[best]) ejected.push(this.slots[best]);
      this.slots[best] = t.id;
    }
    this.judge(tiles);
    return { docked: this.slots.flatMap((id, i) => (id ? [{ id, ...SLOTS[i] }] : [])), ejected };
  }

  private judge(tiles: Tile[]) {
    if (this.state === 'solved') return; // 完成后再拿走牌也不会作废
    const { question } = this;
    if (!question || this.slots.includes(0)) { this.state = 'open'; return; }
    const placed = this.slots.map((id) => tiles.find((t) => t.id === id)!.symbol);
    this.state = placed.every((s, i) => s === question[i]) ? 'solved' : 'wrong';
  }

  /**
   * 按两间房里有没有人来出题。
   * A 房一空就作废题目，下次有人进来再出新的：一个人先看题再跑去 B 房是行不通的，必须两边同时有人。
   * 完成后保持原样，等两间都空了才重新开始，这时返回 true，牌要放回原处。
   */
  visit(inA: boolean, inB: boolean, draw: () => number[]) {
    if (this.state === 'solved') {
      if (inA || inB) return false;
      this.state = 'open'; this.question = null; this.slots = SLOTS.map(() => 0);
      return true;
    }
    if (!inA) this.question = null; else this.question ??= draw();
    return false;
  }
}

if (TILES.length < SLOTS.length) throw new Error('图案牌比槽少，出不了题');

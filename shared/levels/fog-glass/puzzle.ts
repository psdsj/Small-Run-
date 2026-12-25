// 谜题：A 房玻璃上方 5 块屏幕显示题目，B 房的人把对应的图案牌按同样的顺序放进 5 个槽，再按按钮提交。
// 这里只有状态和判定，不含随机数；出题由服务器传入。
import { lookDir } from '../../player/interact.ts';
import { eyeHeight, TICK } from '../../player/sim.ts';
import { inZone } from '../level.ts';
import { BUTTON, ROOM_ZONES, SLOTS, TILES } from './layout.ts';

/** open：作答中；judging：已提交，正在逐个弹出表情；wrong：结果不对，显示一会儿后回到 open；solved：完成 */
export type PuzzleState = 'open' | 'judging' | 'wrong' | 'solved';

/** 出结果前弹出几个表情，每个多久；错误的结果显示多久（秒） */
export const FACES = 4, FACE_SECONDS = 0.8, WRONG_SECONDS = 5;

const REACH = 1.6;                        // 从眼睛到槽或按钮
const SLOT_SLACK = 0.26, BUTTON_SLACK = 0.16; // 准星允许偏离中心的距离；槽取间距的一半，相邻的槽之间没有空档

export type Aim = { on: 'button' } | { on: 'slot'; slot: number } | null;
/** 准星指着谜题的哪一处。服务器据此判定，客户端据此点亮准星，两边不会说法不一。 */
export function aimAt(me: { x: number; y: number; z: number; h: number }, yaw: number, pitch: number, holdingTile: boolean, state: PuzzleState): Aim {
  const ey = me.y + eyeHeight(me.h), d = lookDir(yaw, pitch);
  if (!inZone(ROOM_ZONES[1], me.x, ey, me.z)) return null;
  /** 视线离这一点多远；够不到则为无穷大 */
  const off = (p: { x: number; y: number; z: number }) => {
    const x = p.x - me.x, y = p.y - ey, z = p.z - me.z, along = x * d.x + y * d.y + z * d.z, dist = Math.hypot(x, y, z);
    return along < 0 || dist > REACH ? Infinity : Math.sqrt(Math.max(0, dist * dist - along * along));
  };
  if (canSubmit(state) && off(BUTTON) < BUTTON_SLACK) return { on: 'button' };
  if (!holdingTile) return null;
  const offs = SLOTS.map(off), near = Math.min(...offs);
  return near < SLOT_SLACK ? { on: 'slot', slot: offs.indexOf(near) } : null;
}
const canSubmit = (state: PuzzleState) => state === 'open' || state === 'wrong';

export class Puzzle {
  /** 从左到右的图案编号。A 房没人时没有题目，屏幕是黑的 */
  question: number[] | null = null;
  /** 各槽里牌的物品编号，0 = 空 */
  slots: number[] = SLOTS.map(() => 0);
  state: PuzzleState = 'open';
  private correct = false; // 提交那一刻的判定，之后再动牌也不影响
  private ticks = 0;       // 进入当前状态多久了

  /** 正在显示第几个表情 */
  get face() { return this.state === 'judging' ? Math.min(FACES - 1, Math.floor(this.ticks / TICK / FACE_SECONDS)) : 0; }

  private enter(state: PuzzleState) { this.state = state; this.ticks = 0; }

  /** 把牌放进槽，返回原来在槽里的牌，没有则为 0 */
  place(slot: number, id: number) {
    const old = this.slots[slot];
    this.slots[slot] = id;
    if (this.state === 'wrong') this.enter('open'); // 开始改答案了，不再显示上一次的结果
    return old;
  }

  /** 被拿走的牌离槽。返回需要固定在槽里的牌 */
  sync(holderOf: (id: number) => number) {
    this.slots = this.slots.map((id) => (id && !holderOf(id) ? id : 0));
    return this.slots.flatMap((id, i) => (id ? [{ id, ...SLOTS[i] }] : []));
  }

  /** 提交。没放满、没有题目可对照都算错 */
  submit(symbolOf: (id: number) => number) {
    if (!canSubmit(this.state)) return;
    const { question } = this;
    this.correct = !!question && this.slots.every((id, i) => id !== 0 && symbolOf(id) === question[i]);
    this.enter('judging');
  }

  /** 推进一个 tick */
  step() {
    this.ticks++;
    if (this.state === 'judging' && this.ticks >= FACES * FACE_SECONDS * TICK) this.enter(this.correct ? 'solved' : 'wrong');
    else if (this.state === 'wrong' && this.ticks >= WRONG_SECONDS * TICK) this.enter('open');
  }

  /**
   * 按两间房里有没有人来出题。
   * A 房一空就作废题目，下次有人进来再出新的：一个人先看题再跑去 B 房是行不通的，必须两边同时有人。
   * 完成后保持原样，等两间都空了才重新开始，这时返回 true，牌要放回原处。
   */
  visit(inA: boolean, inB: boolean, draw: () => number[]) {
    if (this.state === 'judging') return false; // 答案已经定了，题目留到出结果，答对时屏幕上才有东西
    if (this.state === 'solved') {
      if (inA || inB) return false;
      this.enter('open'); this.question = null; this.slots = SLOTS.map(() => 0);
      return true;
    }
    if (!inA) this.question = null; else this.question ??= draw();
    return false;
  }
}

if (TILES.length < SLOTS.length) throw new Error('图案牌比槽少，出不了题');

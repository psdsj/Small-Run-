// 谜题：A 房玻璃上方 5 块屏幕显示题目，B 房的人把对应的图案牌按同样的顺序放进 5 个槽，再按按钮提交。
// 这里只有状态和判定，不含随机数；出题由服务器传入。
import { aimOff, BUTTON_SLACK } from '../../player/interact.ts';
import { eyeHeight, TICK } from '../../player/sim.ts';
import { inZone, SLIDE_SECONDS } from '../level.ts';
import { BUTTON, ROOM_ZONES, SLOTS, TILES } from './layout.ts';

/** idle：门开着或正在关，没有在解谜；drawing：门关好了，屏幕正在滚动抽题；open：作答中；judging：已提交，正在逐个弹出表情；wrong：结果不对，显示一会儿后回到 open；solved：完成 */
export type PuzzleState = 'idle' | 'drawing' | 'open' | 'judging' | 'wrong' | 'solved';

/** 抽题一共多久；其中最后多久用来让屏幕一块块停在题目上（秒） */
export const DRAW_SECONDS = 5, STOP_SECONDS = 1.8;
/** 出结果前弹出几个表情，每个多久；错误的结果显示多久（秒） */
export const FACES = 4, FACE_SECONDS = 0.8, WRONG_SECONDS = 5;

const SLOT_SLACK = 0.26; // 准星允许偏离槽中心的距离：取间距的一半，相邻的槽之间没有空档

export type Aim = { on: 'button' } | { on: 'slot'; slot: number } | null;
/** 准星指着谜题的哪一处。服务器据此判定，客户端据此点亮准星，两边不会说法不一。 */
export function aimAt(me: { x: number; y: number; z: number; h: number }, yaw: number, pitch: number, holdingTile: boolean, state: PuzzleState): Aim {
  if (!inZone(ROOM_ZONES[1], me.x, me.y + eyeHeight(me.h), me.z)) return null;
  const off = (p: { x: number; y: number; z: number }) => aimOff(me, yaw, pitch, p);
  if (canSubmit(state) && off(BUTTON) < BUTTON_SLACK) return { on: 'button' };
  if (!holdingTile) return null;
  const offs = SLOTS.map(off), near = Math.min(...offs);
  return near < SLOT_SLACK ? { on: 'slot', slot: offs.indexOf(near) } : null;
}
const canSubmit = (state: PuzzleState) => state === 'open' || state === 'wrong';

export class Puzzle {
  /** 从左到右的图案编号。门开着时没有题目，屏幕是黑的。关门时就定好了，屏幕该停下时才公布，见 shown */
  question: number[] | null = null;
  /** 各槽里牌的物品编号，0 = 空 */
  slots: number[] = SLOTS.map(() => 0);
  state: PuzzleState = 'idle';
  private correct = false; // 提交那一刻的判定，之后再动牌也不影响
  private ticks = 0;       // 进入当前状态多久了

  /** 可以告诉玩家的题目；屏幕开始停下之前不能提前发出去 */
  get shown() {
    const hidden = this.state === 'idle' || (this.state === 'drawing' && this.ticks < (DRAW_SECONDS - STOP_SECONDS) * TICK);
    return hidden ? null : this.question;
  }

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

  /** 提交。没放满算错 */
  submit(symbolOf: (id: number) => number) {
    if (!canSubmit(this.state)) return;
    const question = this.question!;
    this.correct = this.slots.every((id, i) => id !== 0 && symbolOf(id) === question[i]);
    this.enter('judging');
  }

  /** 推进一个 tick */
  step() {
    this.ticks++;
    if (this.state === 'idle' && this.question && this.ticks >= SLIDE_SECONDS * TICK) this.enter('drawing');
    else if (this.state === 'drawing' && this.ticks >= DRAW_SECONDS * TICK) this.enter('open');
    else if (this.state === 'judging' && this.ticks >= FACES * FACE_SECONDS * TICK) this.enter(this.correct ? 'solved' : 'wrong');
    else if (this.state === 'wrong' && this.ticks >= WRONG_SECONDS * TICK) this.enter('open');
  }

  /** 门开始关：等门滑到位再抽题。槽清空，牌由服务器放回架子 */
  start(question: number[]) { this.question = question; this.slots = SLOTS.map(() => 0); this.enter('idle'); }

  /** 门打开：不管做到哪一步都中止，屏幕变黑，不能提交 */
  stop() { this.question = null; this.enter('idle'); }
}

if (TILES.length < SLOTS.length) throw new Error('图案牌比槽少，出不了题');

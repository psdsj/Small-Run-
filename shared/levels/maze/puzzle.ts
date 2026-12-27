// 「摸黑的迷宫」的状态和判定，不含随机数；出题由服务器传入。
import { aimOff, BUTTON_SLACK } from '../../player/interact.ts';
import { eyeHeight, TICK } from '../../player/sim.ts';
import { FACE_SECONDS, FACES, WRONG_SECONDS } from '../fog-glass/puzzle.ts';
import { inZone } from '../level.ts';
import { CONTROL, GLYPH_BUTTONS, HATCHES, MAZE, SLOTS, STATIONS, SUBMIT } from './layout.ts';
import { codeSeconds } from './morse.ts';

/** idle：总控室的门开着，没有在解谜；其余与第一关相同 */
export type MazeState = 'idle' | 'open' | 'judging' | 'wrong' | 'solved';

/** 一局的谜底 */
export interface Question {
  /** 第几种图案 → 用哪种码（CODES 的序号） */
  chart: number[];
  /** 第几台摩斯机 → 它的答案放第几个槽 */
  order: number[];
  /** 第几个槽 → 图案 */
  answer: number[];
  /** 第几扇升降门 → 哪个图形 */
  glyphs: number[];
}

const SLOT_SLACK = 0.26, GLYPH_SLACK = 0.2;
export type Aim = { on: 'submit' } | { on: 'slot' | 'glyph' | 'station'; i: number } | null;
/** 准星指着哪一处机关。服务器据此判定，客户端据此点亮准星。busy：这台摩斯机正在响 */
export function aimAt(me: { x: number; y: number; z: number; h: number }, yaw: number, pitch: number, holdingPlate: boolean, state: MazeState, busy: (station: number) => boolean): Aim {
  const eye = me.y + eyeHeight(me.h), near = (list: readonly { x: number; y: number; z: number }[], slack: number) => {
    const offs = list.map((p) => aimOff(me, yaw, pitch, p)), best = Math.min(...offs);
    return best < slack ? offs.indexOf(best) : -1;
  };
  if (inZone(MAZE, me.x, eye, me.z)) {
    const i = state === 'idle' ? -1 : near(STATIONS, BUTTON_SLACK);
    return i >= 0 && !busy(i) ? { on: 'station', i } : null;
  }
  if (!inZone(CONTROL, me.x, eye, me.z)) return null;
  if ((state === 'open' || state === 'wrong') && near([SUBMIT], BUTTON_SLACK) === 0) return { on: 'submit' };
  const glyph = state === 'idle' ? -1 : near(GLYPH_BUTTONS, GLYPH_SLACK);
  if (glyph >= 0) return { on: 'glyph', i: glyph };
  const slot = holdingPlate ? near(SLOTS, SLOT_SLACK) : -1;
  return slot >= 0 ? { on: 'slot', i: slot } : null;
}

export class MazePuzzle {
  question: Question | null = null;
  /** 各槽里图案板的物品编号，0 = 空 */
  slots: number[] = SLOTS.map(() => 0);
  state: MazeState = 'idle';
  private correct = false;
  private ticks = 0;
  private ringing = STATIONS.map(() => 0); // 各台摩斯机还要响几个 tick

  get face() { return this.state === 'judging' ? Math.min(FACES - 1, Math.floor(this.ticks / TICK / FACE_SECONDS)) : 0; }
  busy = (station: number) => this.ringing[station] > 0;

  private enter(state: MazeState) { this.state = state; this.ticks = 0; }

  start(question: Question) { this.question = question; this.slots = SLOTS.map(() => 0); this.ringing.fill(0); this.enter('open'); }
  stop() { this.question = null; this.ringing.fill(0); this.enter('idle'); }

  /** 按下摩斯机，返回要播放的码 */
  ring(station: number) {
    const { answer, order, chart } = this.question!, code = chart[answer[order[station]]];
    this.ringing[station] = Math.ceil(codeSeconds(code) * TICK);
    return code;
  }

  /** 把板放进槽，返回原来在槽里的，没有则为 0 */
  place(slot: number, id: number) {
    const old = this.slots[slot];
    this.slots[slot] = id;
    if (this.state === 'wrong') this.enter('open');
    return old;
  }

  /** 被拿走的板离槽。返回需要固定在槽里的 */
  sync(holderOf: (id: number) => number) {
    this.slots = this.slots.map((id) => (id && !holderOf(id) ? id : 0));
    return this.slots.flatMap((id, i) => (id ? [{ id, ...SLOTS[i] }] : []));
  }

  submit(symbolOf: (id: number) => number) {
    if (this.state !== 'open' && this.state !== 'wrong') return;
    this.correct = this.slots.every((id, i) => id !== 0 && symbolOf(id) === this.question!.answer[i]);
    this.enter('judging');
  }

  /** 该开着的升降门：没在解谜时全开，免得有人被关在里面；否则看总控室按着哪些图形 */
  open(pressed: Set<number>) { return HATCHES.map((_, i) => !this.question || pressed.has(this.question.glyphs[i])); }

  step() {
    this.ticks++;
    this.ringing = this.ringing.map((n) => Math.max(0, n - 1));
    if (this.state === 'judging' && this.ticks >= FACES * FACE_SECONDS * TICK) this.enter(this.correct ? 'solved' : 'wrong');
    else if (this.state === 'wrong' && this.ticks >= WRONG_SECONDS * TICK) this.enter('open');
  }
}

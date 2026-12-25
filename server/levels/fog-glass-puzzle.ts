// 「起雾的玻璃」的谜题：出题、放牌、提交、把牌固定在槽里、同步状态。规则见 shared/levels/fog-glass/puzzle.ts。
import { randomInt } from 'node:crypto';
import { ROOM_ZONES, SCREENS, TILES } from '../../shared/levels/fog-glass/layout.ts';
import { aimAt, Puzzle } from '../../shared/levels/fog-glass/puzzle.ts';
import { SYMBOLS } from '../../shared/levels/fog-glass/symbols.ts';
import { inZone } from '../../shared/levels/level.ts';
import type { Command, PlayerState } from '../../shared/player/sim.ts';
import type { LevelServerMsg } from '../../shared/protocol.ts';
import type { LiveProp } from '../props.ts';
import type { LevelHost } from './level.ts';

/** 9 种里任选 5 种，不重复，顺序随机 */
function draw() {
  const pool = SYMBOLS.map((_, i) => i);
  return SCREENS.map(() => pool.splice(randomInt(pool.length), 1)[0]);
}

/** 放回架子上自己的位置 */
const putBack = (b: LiveProp) => { Object.assign(b, { x: b.spawn.x, y: b.spawn.y, z: b.spawn.z, vx: 0, vy: 0, vz: 0, yaw: 0, asleep: false }); };

export class PuzzleRun {
  readonly puzzle = new Puzzle();
  private sent = '';
  private where = new Map<number, number>(); // 各玩家在哪间：0 = A，1 = B，-1 = 不在
  private host: LevelHost;

  constructor(host: LevelHost) { this.host = host; this.shuffle(); }

  private get tiles() { return this.host.props.filter((b) => b.spawn.kind === 'tile'); }

  /** 牌在架子上的位置重新打乱。不打乱的话，看过一次就能记住哪块是哪种，用不着透镜了 */
  private shuffle() {
    const spots = [...TILES];
    for (const b of this.tiles) {
      const [{ x, y, z }] = spots.splice(randomInt(spots.length), 1);
      b.spawn = { ...b.spawn, x, y, z }; // 换新对象：原来的由所有房间共用
      if (!b.holder) putBack(b);
    }
  }

  private get message(): LevelServerMsg {
    const { question, slots, state, face } = this.puzzle;
    return { t: 'puzzle', question, filled: slots.map((id) => id !== 0), state, face };
  }

  welcome(send: (msg: LevelServerMsg) => void) { send(this.message); }
  forget(id: number) { this.where.delete(id); }
  step(s: PlayerState, id: number) { this.where.set(id, ROOM_ZONES.findIndex((r) => inZone(r, s.x, s.y, s.z))); }

  /** 左键：按下按钮，或把手里的牌放进指着的槽。槽里已有牌就换到手上 */
  use(p: { id: number; state: PlayerState }, cmd: Command) {
    const { puzzle, host } = this, s = p.state, held = s.holding < 0 ? host.props[-s.holding - 1] : null;
    const aim = aimAt(s, cmd.yaw, cmd.pitch, held?.spawn.kind === 'tile', puzzle.state);
    if (!aim) return false;
    if (aim.on === 'button') { puzzle.submit((id) => host.props[id - 1].spawn.symbol!); return true; }
    const old = puzzle.place(aim.slot, held!.id);
    held!.holder = 0; s.holding = old ? -old : 0;
    if (old) host.props[old - 1].holder = p.id; else s.lift = 0;
    return true;
  }

  tick() {
    const { puzzle, host } = this, where = [...this.where.values()];
    if (puzzle.visit(where.includes(0), where.includes(1), draw)) this.shuffle();
    puzzle.step();
    for (const at of puzzle.sync((id) => host.props[id - 1].holder)) {
      Object.assign(host.props[at.id - 1], { x: at.x, y: at.y, z: at.z, vx: 0, vy: 0, vz: 0, yaw: Math.PI / 2, asleep: true });
    }
    const message = this.message, key = JSON.stringify(message);
    if (key !== this.sent) host.broadcast(message);
    this.sent = key;
  }
}

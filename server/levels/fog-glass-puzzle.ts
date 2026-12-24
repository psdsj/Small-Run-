// 「起雾的玻璃」的谜题：出题、把牌固定在槽里、同步状态。规则见 shared/levels/fog-glass/puzzle.ts。
import { randomInt } from 'node:crypto';
import { ROOM_ZONES, SCREENS } from '../../shared/levels/fog-glass/layout.ts';
import { Puzzle } from '../../shared/levels/fog-glass/puzzle.ts';
import { SYMBOLS } from '../../shared/levels/fog-glass/symbols.ts';
import { inZone } from '../../shared/levels/level.ts';
import type { PlayerState } from '../../shared/player/sim.ts';
import type { LevelServerMsg } from '../../shared/protocol.ts';
import type { LiveProp } from '../props.ts';
import type { LevelHost } from './level.ts';

/** 9 种里任选 5 种，不重复，顺序随机 */
function draw() {
  const pool = SYMBOLS.map((_, i) => i);
  return SCREENS.map(() => pool.splice(randomInt(pool.length), 1)[0]);
}

/** 放回架子上原来的位置 */
const putBack = (b: LiveProp) => { Object.assign(b, { x: b.spawn.x, y: b.spawn.y, z: b.spawn.z, vx: 0, vy: 0, vz: 0, yaw: 0, asleep: false }); };

export class PuzzleRun {
  readonly puzzle = new Puzzle();
  private sent = '';
  private where = new Map<number, number>(); // 各玩家在哪间：0 = A，1 = B，-1 = 不在
  private host: LevelHost;

  constructor(host: LevelHost) { this.host = host; }

  private get message(): LevelServerMsg {
    const { question, slots, state } = this.puzzle;
    return { t: 'puzzle', question, filled: slots.map((id) => id !== 0), state };
  }

  welcome(send: (msg: LevelServerMsg) => void) { send(this.message); }
  forget(id: number) { this.where.delete(id); }
  step(s: PlayerState, id: number) { this.where.set(id, ROOM_ZONES.findIndex((r) => inZone(r, s.x, s.y, s.z))); }

  tick() {
    const { puzzle, host } = this, where = [...this.where.values()];
    const tiles = host.props.filter((b) => b.spawn.kind === 'tile');
    if (puzzle.visit(where.includes(0), where.includes(1), draw)) {
      for (const b of tiles) if (!b.holder) putBack(b);
    }
    const { docked, ejected } = puzzle.dock(tiles.map((b) => ({ id: b.id, x: b.x, y: b.y, z: b.z, holder: b.holder, symbol: b.spawn.symbol! })));
    for (const at of docked) {
      Object.assign(host.props[at.id - 1], { x: at.x, y: at.y, z: at.z, vx: 0, vy: 0, vz: 0, yaw: Math.PI / 2, asleep: true });
    }
    for (const id of ejected) putBack(host.props[id - 1]);
    const message = this.message, key = JSON.stringify(message);
    if (key !== this.sent) host.broadcast(message);
    this.sent = key;
  }
}

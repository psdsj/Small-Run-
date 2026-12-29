// 「平衡板」的服务器规则：收集踩在迷宫上的人，推进迷宫和小球，以及同步。物理见 shared/levels/balance/puzzle.ts。
import { setParam } from '../../shared/levels/balance/config.ts';
import { AREA, board, sizeFor } from '../../shared/levels/balance/layout.ts';
import { aimAt, BalancePuzzle, loadOf } from '../../shared/levels/balance/puzzle.ts';
import { inZone } from '../../shared/levels/level.ts';
import type { Command, PlayerState } from '../../shared/player/sim.ts';
import { type LevelClientMsg, type LevelServerMsg, SNAPSHOT_EVERY } from '../../shared/protocol.ts';
import type { LevelHost, LevelRun } from './level.ts';

const HIT_SPEED = 0.35, HIT_EVERY = 8; // 撞得比这重才出声；两声之间至少隔这么多 tick
const r3 = (v: number) => Math.round(v * 1000) / 1000;

export class BalanceRun implements LevelRun {
  readonly puzzle: BalancePuzzle;
  private players = new Map<number, PlayerState>();
  private sent = '';
  private hitAt = -Infinity;
  private host: LevelHost;

  constructor(host: LevelHost) { this.host = host; this.puzzle = new BalancePuzzle(sizeFor(host.party), host.tuned('balance')); }

  private get message(): LevelServerMsg { const { ball, solved, size } = this.puzzle; return { t: 'balance', x: r3(ball.x), z: r3(ball.z), solved, size }; }

  welcome(send: (msg: LevelServerMsg) => void) { send({ t: 'balance-config', config: this.puzzle.config }); send(this.message); }

  receive(msg: LevelClientMsg) {
    if (!this.host.tunable) return;
    if (msg.t === 'balance-tune' && setParam(this.puzzle.config, msg.key, msg.value)) this.host.broadcast({ t: 'balance-config', config: this.puzzle.config });
    if (msg.t === 'balance-reset') this.puzzle.reset();
  }

  use(p: { id: number; state: PlayerState }, cmd: Command) {
    if (!aimAt(p.state, cmd.yaw, cmd.pitch)) return false;
    this.puzzle.reset();
    this.host.broadcast({ t: 'balance-press' });
    return true;
  }

  step(p: { id: number; state: PlayerState }) { this.players.set(p.id, p.state); }
  forget(id: number) { this.players.delete(id); }
  doors() { /* 没有解谜房 */ }

  tick(n: number) {
    const { puzzle, host } = this;
    if (![...this.players.values()].some((s) => inZone(AREA, s.x, s.y, s.z))) puzzle.reset(); // 人都走了：给下一批人摆好
    const hit = puzzle.step(loadOf(this.players, puzzle.maze.edge)), { gx, gz } = puzzle.slope;
    host.setTilt(board, gx, gz, puzzle.size);
    if (hit > HIT_SPEED && n - this.hitAt >= HIT_EVERY) { this.hitAt = n; host.broadcast({ t: 'balance-hit', speed: r3(hit) }); }
    if (n % SNAPSHOT_EVERY) return;
    const message = this.message, key = JSON.stringify(message);
    if (key !== this.sent) host.broadcast(message);
    this.sent = key;
  }
}

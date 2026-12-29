// 「起雾的玻璃」的服务器规则：道具就位与否、书写与擦拭的判定，以及同步。
import { puzzleRoom } from '../../shared/levels/fog-glass/layout.ts';
import type { PuzzleRoom } from '../../shared/levels/level.ts';
import { setParam } from '../../shared/levels/fog-glass/config.ts';
import { CLOTH, FINGER, glassHit, packFilm, packInk, Pane, sourceAt, type Stroke, touchButtons } from '../../shared/levels/fog-glass/pane.ts';
import { type Command, eyeHeight, type PlayerState } from '../../shared/player/sim.ts';
import { type LevelClientMsg, type LevelServerMsg, SNAPSHOT_EVERY } from '../../shared/protocol.ts';
import type { PropKind } from '../../shared/world/props.ts';
import { PuzzleRun } from './fog-glass-puzzle.ts';
import type { LevelHost, LevelRun } from './level.ts';

const FILM_EVERY = 6; // 每 6 个 tick 发一次起雾程度 = 10Hz

export class FogGlassRun implements LevelRun {
  readonly pane: Pane;
  private strokes: Stroke[] = [];                       // 尚未发出的笔画
  private filmSent = '';
  private touches = new Map<number, [number, number]>(); // 各玩家的手指或布上一刻在玻璃上的位置（毫米）
  readonly quiz: PuzzleRun;
  private host: LevelHost;

  constructor(host: LevelHost) { this.host = host; this.pane = new Pane(host.tuned('fog-glass')); this.quiz = new PuzzleRun(host); }

  welcome(send: (msg: LevelServerMsg) => void) {
    send({ t: 'config', config: this.pane.config });
    send({ t: 'pane', ink: packInk(this.pane.ink) });
    this.quiz.welcome(send);
    this.filmSent = ''; // 让新来的人也收到当前的雾
  }

  receive(msg: LevelClientMsg) {
    if (msg.t === 'tune' && this.host.tunable && setParam(this.pane.config, msg.key, msg.value)) this.host.broadcast({ t: 'config', config: this.pane.config });
    if (msg.t === 'fog' && this.host.tunable) {
      this.pane.fill();
      this.strokes = []; this.touches.clear(); // 清空前的笔画不能再发出去
      this.host.broadcast({ t: 'pane', ink: packInk(this.pane.ink) });
    }
  }

  forget(id: number) { this.touches.delete(id); }

  doors(room: PuzzleRoom, shut: boolean) { if (room === puzzleRoom) this.quiz.doors(shut); }

  use(p: { id: number; state: PlayerState }, cmd: Command) { return this.quiz.use(p, cmd); }

  /** 空手按住左键或右键书写，拿着布按住左键擦拭。 */
  step(p: { id: number; state: PlayerState }, cmd: Command) {
    const { config } = this.pane, s = p.state, cloth = s.holding < 0 && this.host.props[-s.holding - 1].spawn.kind === 'cloth';
    const able = cmd.buttons & touchButtons(s.holding) && !s.daze && (!s.holding || cloth);
    const hit = able ? glassHit({ x: s.x, y: s.y + eyeHeight(s.h), z: s.z }, cmd.yaw, cmd.pitch, config.touchReach) : null;
    if (!hit || (!cloth && !this.pane.canWrite(hit.u, hit.v))) { this.touches.delete(p.id); return; }
    const touch = this.touches.get(p.id), at: [number, number] = [Math.round(hit.u * 1000), Math.round(hit.v * 1000)], from = touch ?? at;
    if (touch && !cloth && Math.hypot(at[0] - from[0], at[1] - from[1]) < 3) return; // 手没动
    const stroke: Stroke = [...from, ...at, cloth ? CLOTH : FINGER, Math.round((cloth ? config.clothRadius : config.fingerRadius) * 1000)];
    this.pane.apply(stroke);
    if (!touch || from[0] !== at[0] || from[1] !== at[1]) this.strokes.push(stroke);
    this.touches.set(p.id, at);
  }

  tick(n: number) {
    this.quiz.tick();
    this.pane.step(this.sourceOf('kettle'), this.sourceOf('ice'));
    if (n % SNAPSHOT_EVERY === 0 && this.strokes.length) this.host.broadcast({ t: 'ink', s: this.strokes.splice(0) });
    if (n % FILM_EVERY === 0) this.sendFilm();
  }

  /** 拿在手里、靠近玻璃的道具才起作用。 */
  private sourceOf(kind: PropKind) {
    const b = this.host.props.find((q) => q.spawn.kind === kind && q.holder);
    return b ? sourceAt(b, this.pane.config.nearDistance) : null;
  }

  private sendFilm() {
    const { hot, cold, hold } = this.pane;
    const msg: LevelServerMsg = { t: 'film', film: packFilm(this.pane.film), hot, cold, hold: Math.max(0, Math.ceil(hold)) }, key = JSON.stringify(msg);
    if (key !== this.filmSent) this.host.broadcast(msg);
    this.filmSent = key;
  }
}

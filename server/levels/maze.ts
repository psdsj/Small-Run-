// 「摸黑的迷宫」的服务器规则：出题、摩斯机、图形按钮和升降门、答案板。状态与判定见 shared/levels/maze/puzzle.ts。
import { randomInt } from 'node:crypto';
import { GLYPHS, GM_SPOTS, HATCHES, MAZE, PLATES, puzzleRoom, SLOTS, STATIONS } from '../../shared/levels/maze/layout.ts';
import { CODES } from '../../shared/levels/maze/morse.ts';
import { aimAt, MazePuzzle } from '../../shared/levels/maze/puzzle.ts';
import { SYMBOLS } from '../../shared/levels/fog-glass/symbols.ts';
import { inZone, type PuzzleRoom } from '../../shared/levels/level.ts';
import { Btn, type Command, type PlayerState, RADIUS } from '../../shared/player/sim.ts';
import type { LevelClientMsg, LevelServerMsg } from '../../shared/protocol.ts';
import type { LiveProp } from '../props.ts';
import type { LevelHost, LevelRun } from './level.ts';

/** 从 0 到 n-1 里不重复地抽 count 个，顺序随机 */
function draw(n: number, count = n) {
  const pool = Array.from({ length: n }, (_, i) => i);
  return Array.from({ length: count }, () => pool.splice(randomInt(pool.length), 1)[0]);
}

const putBack = (b: LiveProp) => { Object.assign(b, { x: b.spawn.x, y: b.spawn.y, z: b.spawn.z, vx: 0, vy: 0, vz: 0, yaw: b.spawn.yaw ?? 0, asleep: false }); };

export class MazeRun implements LevelRun {
  readonly puzzle = new MazePuzzle();
  private holds = new Map<number, number>(); // 玩家 → 正按着的图形按钮
  private players = new Map<number, PlayerState>();
  private solo = false;                // GM 直接开的局：不管总控室的门开没开、有没有人
  private forced = new Set<number>();  // GM 强制打开的升降门
  private sent = '';
  private host: LevelHost;

  constructor(host: LevelHost) { this.host = host; this.shuffle(); }

  private get plates() { return this.host.props.filter((b) => b.spawn.kind === 'plate'); }

  private shuffle() {
    const spots = draw(PLATES.length);
    this.plates.forEach((b, i) => {
      const { x, y, z } = PLATES[spots[i]];
      b.spawn = { ...b.spawn, x, y, z }; // 换新对象：原来的由所有房间共用
      if (!b.holder) putBack(b);
    });
  }

  private get message(): LevelServerMsg {
    const { state, face, slots, question: q } = this.puzzle;
    return { t: 'maze', state, face, filled: slots.map((id) => id !== 0), chart: q && q.chart, order: q && q.order, glyphs: q && q.glyphs, pressed: [...new Set(this.holds.values())].sort(), solo: this.solo, forced: [...this.forced].sort() };
  }

  welcome(send: (msg: LevelServerMsg) => void) { send(this.message); }

  /** 只有 GM 的消息，仅 DEV_TOOLS 时接受 */
  receive(msg: LevelClientMsg, p: { id: number }) {
    if (msg.t !== 'maze-gm' || !this.host.tunable) return;
    if (msg.act === 'start') { this.solo = true; this.begin(); }
    if (msg.act === 'stop') { this.solo = false; this.end(); }
    if (msg.act === 'hatch' && this.puzzle.question && HATCHES[msg.i] && !this.forced.delete(msg.i)) this.forced.add(msg.i);
    if (msg.act === 'go' && GM_SPOTS[msg.i]) this.host.teleport(p.id, GM_SPOTS[msg.i]);
  }

  forget(id: number) { this.holds.delete(id); this.players.delete(id); }

  /** 总控室的门关上就出一道新题，打开就中止 */
  doors(room: PuzzleRoom, shut: boolean) {
    if (room !== puzzleRoom) return;
    if (shut) this.begin(); else if (!this.solo) this.end();
  }

  private end() { this.holds.clear(); this.forced.clear(); this.puzzle.stop(); }

  private begin() {
    this.end();
    this.puzzle.start({ chart: draw(CODES.length, SYMBOLS.length), order: draw(STATIONS.length), answer: draw(SYMBOLS.length, SLOTS.length), glyphs: draw(GLYPHS, HATCHES.length) });
    this.shuffle();
    // 上一局丢在迷宫深处的对讲机回到入口；有人拿着的不动
    for (const b of this.host.props) if (b.spawn.net === 'maze' && !b.holder) putBack(b);
  }

  use(p: { id: number; state: PlayerState }, cmd: Command) {
    const { puzzle, host } = this, s = p.state, held = s.holding < 0 ? host.props[-s.holding - 1] : null;
    const aim = aimAt(s, cmd.yaw, cmd.pitch, held?.spawn.kind === 'plate', puzzle.state, puzzle.busy);
    if (!aim) return false;
    if (aim.on === 'submit') puzzle.submit((id) => host.props[id - 1].spawn.symbol!);
    else if (aim.on === 'glyph') this.holds.set(p.id, aim.i);
    else if (aim.on === 'station') host.broadcast({ t: 'morse', station: aim.i, code: puzzle.ring(aim.i) });
    else {
      const old = puzzle.place(aim.i, held!.id);
      held!.holder = 0; s.holding = old ? -old : 0;
      if (old) host.props[old - 1].holder = p.id; else s.lift = 0;
      host.broadcast({ t: 'plated', slot: aim.i }); // 换板时槽一直是满的，光看状态听不出来
    }
    return true;
  }

  /** 松手、转开视线或走远，图形按钮就弹起来 */
  step(p: { id: number; state: PlayerState }, cmd: Command) {
    this.players.set(p.id, p.state);
    const glyph = this.holds.get(p.id);
    if (glyph === undefined) return;
    const aim = cmd.buttons & Btn.Use && !p.state.daze && !p.state.held ? aimAt(p.state, cmd.yaw, cmd.pitch, false, this.puzzle.state, this.puzzle.busy) : null;
    if (aim?.on !== 'glyph' || aim.i !== glyph) this.holds.delete(p.id);
  }

  tick() {
    const { puzzle, host } = this;
    puzzle.step();
    for (const at of puzzle.sync((id) => host.props[id - 1].holder)) {
      Object.assign(host.props[at.id - 1], { x: at.x, y: at.y, z: at.z, vx: 0, vy: 0, vz: 0, yaw: Math.PI, asleep: true });
    }
    puzzle.open(new Set(this.holds.values())).forEach((open, i) => {
      host.setHatch(HATCHES[i], open || this.forced.has(i) || (host.isHatchOpen(HATCHES[i]) && this.inTheWay(i)));
    });
    const message = this.message, key = JSON.stringify(message);
    if (key !== this.sent) host.broadcast(message);
    this.sent = key;
  }

  /** 有人或东西正在门洞里：先不落下来，免得把人挤进墙里 */
  private inTheWay(i: number) {
    const h = HATCHES[i], under = (p: { x: number; z: number }, r: number) => Math.abs(p.x - h.x) < h.hx + r && Math.abs(p.z - h.z) < h.hz + r;
    return [...this.players.values()].some((s) => inZone(MAZE, s.x, s.y + 0.1, s.z) && under(s, RADIUS)) || this.host.props.some((b) => under(b, b.r) && b.y < h.top);
  }
}

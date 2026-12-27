// 联机状态：本地玩家预测 + 回滚重放，远端玩家快照插值。不涉及渲染。
import { packCommand, type ServerMsg, type WireProp, type WireCommand, type WirePlayer } from '../../../shared/protocol.ts';
import { propSpawns } from '../../../shared/world/map.ts';
import type { PropKind } from '../../../shared/world/props.ts';
import { lensAtEye } from '../world/lens.ts';
import { stopAtGlass, touching } from '../levels/fog-glass/touch.ts';
import { reachOut } from '../../../shared/world/ball.ts';
import { type Body, Btn, carryPoint, CROUCH_H, type Command, createState, DT, type PlayerState, type PropCollider, stepPlayer } from '../../../shared/player/sim.ts';

const INTERP_DELAY = 100;     // 远端玩家显示在多少毫秒之前
const RESYNC = 250;           // 播放进度偏差超过这么多毫秒就直接跳过去
const MAX_CATCHUP = 10;       // 掉帧后一次最多补多少个 tick
const SNAP_DISTANCE = 3;      // 误差超过此值视为瞬移，不做平滑

const HANG_ARMS = Btn.RaiseL | Btn.RaiseR; // 挂在铆钉上时两手举着，动作和举双手一样

export interface View {
  x: number; y: number; z: number; h: number;
  yaw: number; pitch: number; buttons: number; grounded: boolean;
  held: number; holding: number; lift: number;
  hanging: boolean; // 挂在铆钉上
}
export interface PropView { id: number; x: number; y: number; z: number; r: number; holder: number; kind: PropKind; yaw: number; pitch: number; on: boolean; /** 颜料笔蘸着的颜料，0 = 干净 */ dye: number }
interface Snapshot { time: number; players: Map<number, WirePlayer>; props: WireProp[] }
type Vec = { x: number; y: number; z: number };

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const lerpAngle = (a: number, b: number, t: number) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;

/** 把突变的位移差摊到之后几帧里，让修正不可见。 */
class Smoother {
  x = 0; y = 0; z = 0;
  add(from: Vec, to: Vec) {
    this.x += from.x - to.x; this.y += from.y - to.y; this.z += from.z - to.z;
    if (Math.hypot(this.x, this.y, this.z) > SNAP_DISTANCE) this.x = this.y = this.z = 0;
  }
  decay(dt: number) { const k = Math.exp(-14 * dt); this.x *= k; this.y *= k; this.z *= k; }
}

export class Session {
  readonly id: number;
  readonly views = new Map<number, View>();
  readonly props = new Map<number, PropView>();
  /** 最近一次服务器修正的幅度，调试用 */
  correction = 0;
  /** 一天中的时刻，0–1 */
  day = 0.1;
  maxCorrection = 0;

  private send: (c: WireCommand[]) => void;
  private state: PlayerState;
  private prev: Vec & { h: number; lift: number };
  private aim = { yaw: 0, pitch: 0 };        // 当前帧的朝向，比最近一条指令更新
  private buttons = 0;
  private seq = 0;
  private pending: Command[] = [];
  private outbox: WireCommand[] = [];
  private accumulator = 0;
  private bodies = new Map<number, Body>();  // 最新快照中的其他玩家，供预测碰撞
  private colliders: PropCollider[] = [];    // 最新快照中的物品，同上
  private snapshots: Snapshot[] = [];
  private clock: number | null = null;       // 服务器时间 - 本地时间
  private playhead = 0;                      // 远端玩家正播放到的服务器时间
  private localSmooth = new Smoother();
  private propSmooth = new Map<number, { smooth: Smoother; frame: string }>();
  private remote = new Map<number, { smooth: Smoother; ride: number }>();

  constructor(id: number, send: (c: WireCommand[]) => void) {
    this.id = id; this.send = send;
    this.state = createState(id);
    this.prev = { ...this.state };
  }

  get pendingCount() { return this.pending.length; }

  onSnapshot(msg: Extract<ServerMsg, { t: 's' }>) {
    this.day = msg.day;
    const sample = msg.time - performance.now();
    this.clock = this.clock === null || sample > this.clock ? sample : this.clock + (sample - this.clock) * 0.02;

    const players = new Map(msg.p.map((p) => [p[0], p]));
    this.snapshots.push({ time: msg.time, players, props: msg.b });
    while (this.snapshots.length > 2 && this.snapshots[1].time < msg.time - 1000) this.snapshots.shift();

    this.pending = this.pending.filter((c) => c.seq > msg.ack);
    this.keepVisualPosition(() => {
      this.bodies.clear();
      for (const [id, x, y, z, , , h, , , ride, held, , lift] of msg.p) if (id !== this.id) this.bodies.set(id, { id, x, y, z, h, ride, held, lift });
      this.colliders = msg.b.map(([id, x, y, z, holder]) => ({ id, x, y, z, holder, r: propSpawns[id - 1].r }));
      const old = this.state;
      this.state = { ...msg.you };
      for (const c of this.pending) stepPlayer(this.state, c, this.bodies, this.colliders);
      const s = this.state, dx = s.x - old.x, dy = s.y - old.y, dz = s.z - old.z;
      this.prev.x += dx; this.prev.y += dy; this.prev.z += dz;
      if (!s.ride && !s.held && !old.ride && !old.held) {
        this.correction = Math.hypot(dx, dy, dz);
        this.maxCorrection = Math.max(this.maxCorrection, this.correction);
      }
    });
  }

  /** 每个渲染帧调用一次。aim：此刻的朝向，屏幕刷新率高于模拟频率时人物也要紧跟镜头。 */
  update(dt: number, sample: () => Omit<Command, 'seq'>, aim: { yaw: number; pitch: number }) {
    if (this.clock === null) return;
    this.aim = { yaw: aim.yaw, pitch: aim.pitch };
    // 按帧间隔匀速播放，时钟估计的跳动只慢慢追，不直接反映到画面上
    this.playhead += dt * 1000;
    const drift = performance.now() + this.clock - INTERP_DELAY - this.playhead;
    this.playhead += Math.abs(drift) > RESYNC ? drift : drift * (1 - Math.exp(-dt));
    this.accumulator = Math.min(this.accumulator + dt, MAX_CATCHUP * DT);
    while (this.accumulator >= DT) {
      this.accumulator -= DT;
      const cmd = { seq: ++this.seq, ...sample() };
      this.pending.push(cmd);
      this.buttons = cmd.buttons;
      if (this.pending.length > 120) this.pending.shift(); // 断线期间不无限累积
      this.outbox.push(packCommand(cmd));
      const ride = this.state.ride, before = ride ? this.displayed(1) : null;
      const { x, y, z, h, lift } = this.state;
      stepPlayer(this.state, cmd, this.bodies, this.colliders);
      this.prev = { x, y, z, h, lift };
      const moved = Math.hypot(this.state.x - x, this.state.z - z);
      if (moved > SNAP_DISTANCE) this.prev = { ...this.state };       // 重生
      else if (this.state.grounded && Math.abs(this.state.y - y) > 0.08 && ride === this.state.ride) {
        this.localSmooth.y += y - this.state.y; this.prev.y = this.state.y;  // 台阶
      }
      if (ride !== this.state.ride) {
        // 踩上/离开别人：坐标系在"预测"与"插值"之间切换，抹平接缝
        this.localSmooth.add(before ?? { x, y, z }, this.displayed(0));
      }
    }
    if (this.outbox.length >= 2) { this.send(this.outbox); this.outbox = []; }

    this.localSmooth.decay(dt);
    for (const r of this.remote.values()) r.smooth.decay(dt);
    for (const r of this.propSmooth.values()) r.smooth.decay(dt);
    this.buildViews();
  }

  private keepVisualPosition(change: () => void) {
    const alpha = this.accumulator / DT, before = this.displayed(alpha);
    change();
    this.localSmooth.add(before, this.displayed(alpha));
  }

  /**
   * 本地玩家未加平滑的显示位置。踩在别人头上时，预测用的是同伴的最新位置，
   * 而画面上的同伴是插值后的旧位置，所以要按"相对同伴的偏移"来画。
   */
  private displayed(alpha: number): Vec {
    const s = this.state, p = this.prev, holder = this.views.get(s.held);
    if (holder) return carryPoint(holder, 0);
    const out = { x: lerp(p.x, s.x, alpha), y: lerp(p.y, s.y, alpha), z: lerp(p.z, s.z, alpha) };
    const body = this.bodies.get(s.ride), view = this.views.get(s.ride);
    if (body && view) { out.x += view.x - body.x; out.y += view.y + view.h - body.y - body.h; out.z += view.z - body.z; }
    return out;
  }

  private buildViews() {
    const t = this.playhead, snaps = this.snapshots;
    let i = snaps.length - 1;
    while (i > 0 && snaps[i].time > t) i--;
    const a = snaps[i], b = snaps[i + 1] ?? a;
    const k = b === a ? 0 : Math.max(0, Math.min(1, (t - a.time) / (b.time - a.time)));

    const old = new Map(this.views);
    this.views.clear();
    const visiting = new Set<number>();

    const resolve = (id: number): View | undefined => {
      const done = this.views.get(id);
      if (done || visiting.has(id)) return done;
      visiting.add(id);
      const view = id === this.id ? this.localView(resolve) : this.remoteView(id, a, b, k, old.get(id), resolve);
      if (view) this.views.set(id, view);
      return view;
    };
    resolve(this.id);
    for (const id of b.players.keys()) resolve(id);
    this.buildProps(a, b, k);
    for (const id of this.remote.keys()) if (!b.players.has(id)) this.remote.delete(id);
  }

  private buildProps(sa: Snapshot, sb: Snapshot, k: number) {
    const latest = this.snapshots.at(-1)!.props;
    sb.props.forEach(([id, x, y, z, shown, yaw, state], i) => {
      const a = sa.props[i], { r, kind } = propSpawns[id - 1], old = this.props.get(id);
      // 自己抓/放要立即反映，别人的则跟随插值时间线
      const now = latest[i][4], holder = now === this.id ? now : shown === this.id ? 0 : shown;
      const carrier = this.views.get(holder);
      const pos = carrier ? reachOut(carrier, carryPoint(carrier, r, kind !== 'ball'), r) : { x: lerp(a[1], x, k), y: lerp(a[2], y, k), z: lerp(a[3], z, k) };
      const wiping = carrier && kind === 'cloth' ? touching(carrier) : null;
      if (carrier) pos.x = stopAtGlass(carrier, pos.x, kind === 'cloth' ? 0.05 : r);
      if (wiping) Object.assign(pos, { x: stopAtGlass(carrier!, wiping.x, 0.05), y: wiping.y, z: wiping.z });
      const raised = carrier && lensAtEye(carrier, kind);
      if (raised) Object.assign(pos, raised, { x: stopAtGlass(carrier, raised.x, r) });
      const frame = `${holder}${wiping || raised ? 'w' : ''}`; // 位置的参照变了就抹平接缝
      let entry = this.propSmooth.get(id);
      if (!entry) this.propSmooth.set(id, entry = { smooth: new Smoother(), frame });
      if (entry.frame !== frame && old) { entry.smooth.x = entry.smooth.y = entry.smooth.z = 0; entry.smooth.add(old, pos); }
      entry.frame = frame;
      const o = entry.smooth;
      const turn = carrier && (kind === 'tile' || kind === 'plate') ? Math.PI * carrier.lift : 0; // 图案牌：捧着时朝自己，举过头顶时转向前方给别人看
      this.props.set(id, {
        id, r, kind, holder, on: kind !== 'brush' && state === 1, dye: kind === 'brush' ? state : 0, yaw: carrier ? carrier.yaw + turn : yaw, pitch: carrier?.pitch ?? 0,
        x: pos.x + o.x, y: pos.y + o.y, z: pos.z + o.z,
      });
    });
  }

  private localView(resolve: (id: number) => View | undefined): View {
    const base = this.state.held || this.state.ride;
    if (base) resolve(base);
    const alpha = this.accumulator / DT, p = this.displayed(alpha), s = this.state, o = this.localSmooth;
    return {
      x: p.x + o.x, y: p.y + o.y, z: p.z + o.z, h: lerp(this.prev.h, s.h, alpha),
      yaw: this.aim.yaw, pitch: this.aim.pitch, buttons: s.hang ? this.buttons | HANG_ARMS : this.buttons, grounded: s.grounded, hanging: s.hang > 0,
      held: s.held, holding: s.holding, lift: lerp(this.prev.lift, s.lift, alpha),
    };
  }

  private remoteView(id: number, sa: Snapshot, sb: Snapshot, k: number, old: View | undefined, resolve: (id: number) => View | undefined): View | undefined {
    const b = sb.players.get(id);
    if (!b) return undefined;
    const a = sa.players.get(id) ?? b;
    let entry = this.remote.get(id);
    if (!entry) this.remote.set(id, entry = { smooth: new Smoother(), ride: b[9] });

    // 两帧都踩着同一个人时，在"相对头顶"的坐标系里插值，叠罗汉才不会抖
    const ca = sa.players.get(a[9]), cb = sb.players.get(b[9]);
    const carrier = a[9] === b[9] && ca && cb ? resolve(b[9]) : undefined;
    const pos = { x: lerp(a[1], b[1], k), y: lerp(a[2], b[2], k), z: lerp(a[3], b[3], k) };
    if (carrier && ca && cb) {
      pos.x += carrier.x - lerp(ca[1], cb[1], k);
      pos.y += carrier.y + carrier.h - lerp(ca[2] + ca[6], cb[2] + cb[6], k);
      pos.z += carrier.z - lerp(ca[3], cb[3], k);
    }
    const holder = b[10] ? resolve(b[10]) : undefined;
    if (holder) Object.assign(pos, carryPoint(holder, 0));
    const ride = holder ? -b[10] : carrier ? b[9] : 0; // 当前坐标系；切换时抹平接缝
    if (ride !== entry.ride && old) { entry.smooth.x = entry.smooth.y = entry.smooth.z = 0; entry.smooth.add(old, pos); }
    entry.ride = ride;
    const o = entry.smooth;
    return {
      x: pos.x + o.x, y: pos.y + o.y, z: pos.z + o.z, h: lerp(a[6], b[6], k),
      yaw: lerpAngle(a[4], b[4], k), pitch: lerp(a[5], b[5], k), buttons: b[8] === 2 ? b[7] | HANG_ARMS : b[7], grounded: b[8] === 1, hanging: b[8] === 2,
      held: b[10], holding: b[11], lift: lerp(a[12], b[12], k),
    };
  }
}

export const isSitting = (v: View) => (v.buttons & Btn.Sit) !== 0 && v.grounded && v.h < CROUCH_H;

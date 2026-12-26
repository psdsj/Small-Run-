// 模拟玩家：各自循环演示一类动作，方便在第三人称下查看。它们只产生按键指令，
// 之后和真人走同一套模拟，所以可以被抱起、踩头、推挤、抢球。
import { propSpawns, solidsNear } from '../shared/world/map.ts';
import { GROUND, terrainHeight } from '../shared/world/terrain.ts';
import { Btn, type Command, DT, eyeHeight, type PlayerState } from '../shared/player/sim.ts';
import type { LiveProp } from './props.ts';

const { Run, Jump, Crouch, Sit, Use, RaiseL, Drop, RaiseR } = Btn;
const SOUTH = Math.PI, WEST = Math.PI / 2; // 朝向：+Z（面向广场）、-X
const ARRIVE = 0.5, STRAY = 1.5;           // 离岗位多近算到位、多远算走散
const GIVE_UP = 20;                        // 走这么久还回不去就直接送回
const TURN = 9;                            // 转身速度，弧度/秒

type Keys = Partial<Pick<Command, 'buttons' | 'mx' | 'mz' | 'yaw' | 'pitch'>>;
interface Act { name: string; time: number; keys?: (t: number) => Keys; start?: (s: PlayerState) => void }
interface Post { x: number; z: number; y?: number }
/** 机器人能看到的东西 */
export interface Scene { humans: { state: PlayerState; last: Command }[]; props: LiveProp[] }

const clear = (s: PlayerState, at: Post) => Object.assign(s, { x: at.x, y: at.y ?? terrainHeight(at.x, at.z), z: at.z, vx: 0, vy: 0, vz: 0, ride: 0 });
const headingTo = (s: PlayerState, x: number, z: number) => Math.atan2(s.x - x, s.z - z);
const far = (s: PlayerState, p: Post) => Math.hypot(s.x - p.x, s.z - p.z);

export abstract class Bot {
  readonly name: string;
  /** 决定身上的颜色，见 shared/world/dyes.ts 的 startingLook */
  readonly color: number;
  readonly grabs: boolean = false;
  /** 要显示在头顶的新动作名；由房间取走 */
  say: string | null = null;
  protected post: Post;
  protected yaw = SOUTH;
  private lost = 0; private heldFor = 0; private lastX = 0; private lastZ = 0; private stuck = 0;

  constructor(name: string, color: number, post: Post) { this.name = name; this.color = color; this.post = post; }

  spawn(s: PlayerState) { clear(s, this.post); }

  think(s: PlayerState, scene: Scene): Command {
    let keys: Keys;
    if (s.held) { // 被抱着：站一会儿、坐一会儿
      this.heldFor += DT; this.lost = 0;
      keys = { buttons: this.heldFor % 8 > 5 ? Sit : 0 };
    } else {
      this.heldFor = 0;
      keys = this.act(s, scene);
    }
    const want = keys.yaw ?? this.yaw, d = Math.atan2(Math.sin(want - this.yaw), Math.cos(want - this.yaw));
    this.yaw += Math.max(-TURN * DT, Math.min(TURN * DT, d));
    return { seq: 0, buttons: 0, mx: 0, mz: 0, pitch: 0, ...keys, yaw: this.yaw };
  }

  protected abstract act(s: PlayerState, scene: Scene): Keys;

  /** 走向某处；被挡住就跳一下 */
  protected walkTo(s: PlayerState, x: number, z: number, buttons = 0): Keys {
    this.stuck = Math.hypot(s.x - this.lastX, s.z - this.lastZ) < 0.5 * DT ? this.stuck + DT : 0;
    this.lastX = s.x; this.lastZ = s.z;
    return { mz: 1, yaw: headingTo(s, x, z), buttons: buttons | (this.stuck > 0.3 && this.stuck % 0.6 < 0.1 ? Jump : 0) };
  }

  /** 不在岗位上（被抱走、推开）时返回回去的按键，到位了返回 null。 */
  protected goHome(s: PlayerState, limit = STRAY): Keys | null {
    const off = far(s, this.post) + (this.post.y !== undefined && Math.abs(s.y - this.post.y) > 0.5 && s.grounded ? limit : 0);
    if (!this.lost && off < limit) return null;
    if (off < ARRIVE) { this.lost = 0; return null; }
    this.lost += DT;
    if (this.lost > GIVE_UP || (this.post.y !== undefined && this.lost > 3)) { this.lost = 0; this.spawn(s); return null; } // 高处的岗位走不上去
    return this.walkTo(s, this.post.x, this.post.z);
  }
}

/** 按顺序循环演示一串动作 */
class Performer extends Bot {
  private acts: Act[]; private limit: number;
  private index = 0; private t = 0;
  constructor(name: string, color: number, post: Post, acts: Act[], facing = SOUTH, limit = STRAY) {
    super(name, color, post);
    this.acts = acts; this.yaw = this.facing = facing; this.limit = limit;
  }
  private facing: number;

  protected act(s: PlayerState): Keys {
    const back = s.daze ? null : this.goHome(s, this.limit);
    if (back) { this.t = 0; return back; }
    if (this.t >= this.acts[this.index].time) { this.t = 0; this.index = (this.index + 1) % this.acts.length; }
    const a = this.acts[this.index];
    if (!this.t) { this.say = a.name; a.start?.(s); }
    this.t += DT;
    return { yaw: this.facing, ...a.keys?.(this.t) };
  }
}

/** 在一条东西向的线上来回，演示各种步态 */
class Pacer extends Bot {
  private modes: { name: string; buttons: number; mx: number; mz: number }[];
  private reach: number; private dir = 1; private t = 0; private index = -1;
  constructor(name: string, color: number, post: Post, reach: number, modes: Pacer['modes']) { super(name, color, post); this.reach = reach; this.modes = modes; }

  protected act(s: PlayerState): Keys {
    const off = s.x - this.post.x;
    if (Math.abs(s.z - this.post.z) > 1 || Math.abs(off) > this.reach + 1) this.astray = true;
    if (this.astray) { const back = this.goHome(s, ARRIVE); if (back) return back; this.astray = false; }
    this.t -= DT;
    const end = off * this.dir > this.reach;
    if (end) this.dir = -this.dir;
    if (this.index < 0 || (end && this.t <= 0)) { // 到头才换步态，每种至少看 6 秒
      this.index = (this.index + 1) % this.modes.length; this.t = 6;
      this.say = this.modes[this.index].name;
    }
    const { buttons, mx, mz } = this.modes[this.index];
    if (!mz) return { buttons, mx: -this.dir, yaw: SOUTH }; // 横走时始终面向广场
    return { buttons, mx, mz, yaw: -this.dir * Math.PI / 2 + Math.atan2(mx, mz) };
  }
  private astray = false;
}

/** 跟着最近的真人做同样的操作 */
class Mimic extends Bot {
  private following = false; private idle = 0;
  protected act(s: PlayerState, { humans }: Scene): Keys {
    const near = humans.toSorted((a, b) => far(a.state, s) - far(b.state, s))[0], on = !!near && far(near.state, s) < 15;
    if (on !== this.following) { this.following = on; if (on) this.say = '我学你的动作'; }
    const { buttons, mx, mz, yaw, pitch } = on ? near.last : { buttons: 0, mx: 0, mz: 0, yaw: SOUTH, pitch: 0 };
    this.idle = buttons || mx || mz ? 0 : this.idle + DT;
    if (!on || this.idle > 1.5) { const back = this.goHome(s); if (back) return back; } // 真人停手了才回岗位，免得漏学
    // 离岗位太远时不再往外走，手和姿势照学
    const outward = (mx * Math.cos(yaw) - mz * Math.sin(yaw)) * (s.x - this.post.x) + (-mx * Math.sin(yaw) - mz * Math.cos(yaw)) * (s.z - this.post.z) > 0;
    const stop = outward && far(s, this.post) > 4;
    return { buttons, mx: stop ? 0 : mx, mz: stop ? 0 : mz, yaw, pitch };
  }
}

/** 捡球，然后轮流踢、抛；球在别人手里就举手讨要 */
class Kicker extends Bot {
  override readonly grabs = true;
  private ball: number; private t = 0; private chase = 0; private turn = 0; private asked = false; private rest = 0;
  constructor(name: string, color: number, post: Post, ball: number) { super(name, color, post); this.ball = ball; }

  protected act(s: PlayerState, { props }: Scene): Keys {
    const b = props[this.ball], home = this.post;
    if (s.holding) {
      this.chase = 0; this.asked = false;
      const over = this.turn % 2 === 1, hold = over ? RaiseL : 0;
      if (!this.t) this.say = over ? '抛球' : '踢球';
      this.t += DT;
      const yaw = s.x < home.x - 3 ? headingTo(s, home.x, home.z) : headingTo(s, home.x - 8, home.z); // 在空地上来回踢
      if (this.t > 1.9) this.rest = 1.2;
      return { yaw, pitch: over ? 0.35 : 0, buttons: hold | (this.t > 1.2 && this.t < 1.9 ? Drop : 0) };
    }
    if (this.t) { this.t = 0; this.turn++; }
    if ((this.rest -= DT) > 0) return {}; // 看完出手后的动作再去追
    if (b.holder) {
      if (!this.asked) { this.asked = true; this.say = '把球传给我'; }
      return { yaw: headingTo(s, b.x, b.z), buttons: RaiseL | RaiseR };
    }
    this.chase += DT;
    if (this.chase > GIVE_UP || Math.hypot(b.x - home.x, b.z - home.z) > 25) { // 球够不着了，放回原处
      const at = propSpawns[this.ball];
      Object.assign(b, { x: at.x, y: terrainHeight(at.x, at.z) + b.r, z: at.z, vx: 0, vy: 0, vz: 0, asleep: false });
      this.spawn(s); this.chase = 0;
    }
    const away = Math.hypot(b.x - s.x, b.z - s.z);
    if (away > 0.95) return this.walkTo(s, b.x, b.z, away > 4 ? Run : 0);
    return { yaw: headingTo(s, b.x, b.z), pitch: Math.atan2(b.y - s.y - eyeHeight(s.h), away), buttons: this.chase % 0.5 < 0.1 ? Use : 0 };
  }
}

/** 离出生点最近的、深度够游泳的海面 */
function sea(): Post {
  for (let r = 50; r < 90; r++) for (let a = 0; a < 48; a++) {
    const x = Math.cos(a / 24 * Math.PI) * r, z = Math.sin(a / 24 * Math.PI) * r;
    if (terrainHeight(x, z) < -2 && !solidsNear(x, z).length) return { x, z, y: -0.95 };
  }
  throw new Error('没有海');
}

const hold = (buttons: number) => () => ({ buttons });
/** 每次进场重新生成。人满时从最后一个开始让位。 */
export function createBots(): Bot[] {
  const row = -8.5, deck = GROUND + 2, tower = { x: 5.5, z: row };
  return [
    new Pacer('走和跑', 5, { x: -1, z: -13.5 }, 6, [
      { name: '走', buttons: 0, mx: 0, mz: 1 }, { name: '跑', buttons: Run, mx: 0, mz: 1 },
      { name: '蹲着走', buttons: Crouch, mx: 0, mz: 1 }, { name: '蹲着快走', buttons: Crouch | Run, mx: 0, mz: 1 },
    ]),
    new Pacer('横走倒退', 3, { x: -1, z: -11 }, 5, [
      { name: '横着走', buttons: 0, mx: 1, mz: 0 }, { name: '横着跑', buttons: Run, mx: 1, mz: 0 },
      { name: '倒退走', buttons: 0, mx: 0, mz: -1 }, { name: '倒退跑', buttons: Run, mx: 0, mz: -1 }, { name: '斜着走', buttons: 0, mx: 1, mz: 1 },
    ]),
    new Mimic('学你', 8, { x: 0, z: row }),
    new Performer('站蹲坐', 1, { x: -5, z: row }, [{ name: '站着', time: 5 }, { name: '蹲下', time: 4, keys: hold(Crouch) }, { name: '坐下', time: 5, keys: hold(Sit) }]),
    new Performer('手势', 7, { x: -2.5, z: row }, [
      { name: '举左手', time: 3, keys: hold(RaiseL) }, { name: '举右手', time: 3, keys: hold(RaiseR) }, { name: '举双手', time: 3, keys: hold(RaiseL | RaiseR) },
      { name: '指前方', time: 3, keys: hold(Use) }, { name: '上下指', time: 4, keys: (t) => ({ buttons: Use, pitch: Math.sin(t * 2) * 0.9 }) },
      { name: '学飞机', time: 4, keys: hold(RaiseL | RaiseR | Use | Drop) }, { name: '抬头低头', time: 4, keys: (t) => ({ pitch: Math.sin(t * 1.6) * 1.3 }) },
    ]),
    new Performer('跳', 2, { x: 2.5, z: row }, [
      { name: '原地跳', time: 5, keys: (t) => ({ buttons: t % 1.6 > 0.6 && t % 1.6 < 0.7 ? Jump : 0 }) },
      { name: '蹲着跳', time: 5, keys: (t) => ({ buttons: Crouch | (t % 1.6 > 0.6 && t % 1.6 < 0.7 ? Jump : 0) }) },
    ]),
    new Kicker('踢球', 0, { x: -7.5, z: 1 }, 4),
    new Performer('摔晕', 4, tower, [
      { name: '从高处摔下', time: 5, start: (s) => { clear(s, { ...tower, y: terrainHeight(tower.x, tower.z) + 6.5 }); s.grounded = false; s.airTop = s.y; } }, { name: '缓一缓', time: 3 },
    ]),
    new Performer('坐边缘', 9, { x: 16.2, z: 0, y: deck }, [{ name: '垂腿坐', time: 12, keys: hold(Sit) }, { name: '站起来', time: 3 }], WEST, 0.6),
    new Performer('游泳', 10, sea(), [{ name: '原地游', time: 5 }, { name: '绕圈游', time: 12, keys: (t) => ({ mz: 1, yaw: t * 0.9 }) }], 0, 6),
  ];
}

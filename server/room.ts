import { randomBytes, randomInt } from 'node:crypto';
import type { WebSocket } from 'ws';
import { type ClientMsg, MAX_CHAT, MAX_PLAYERS, type ServerMsg, SNAPSHOT_EVERY, unpackCommand, type WireProp, type WirePlayer } from '../shared/protocol.ts';
import { inZone, SLIDE_SECONDS, type Turnstile } from '../shared/levels/level.ts';
import { DEV_TOOLS } from '../shared/flags.ts';
import { DAY_MINUTES } from '../shared/world/day.ts';
import { levels as layouts } from '../shared/levels/index.ts';
import type { Party } from '../shared/levels/level.ts';
import { isPanel } from '../shared/panels.ts';
import { boards, DoorState, hatches, propSpawns, puzzleRooms, radioRoomAt, roomAt, solidsNear, turnstiles, useDoors } from '../shared/world/map.ts';
import { probe } from '../shared/world/solid.ts';
import { hears, isRadio } from '../shared/world/props.ts';
import { LEVEL_BUTTONS } from '../shared/world/level-hall.ts';
import { type Look, startingLook } from '../shared/world/dyes.ts';
import { terrainHeight, arrival, environmentAt, environments, levelArrival, WATER } from '../shared/world/terrain.ts';
import { useBrush } from '../shared/player/paint.ts';
import { pickRivet } from '../shared/player/rivet.ts';
import { type Launch, launchVelocity, LONG_PRESS, pickDoorButton, pickLevel, pickTarget, pickTurnstile, WINDUP } from '../shared/player/interact.ts';
import { Btn, carryPoint, ceiling, type Command, carryRiders, createState, eyeHeight, isAbove, isSwimming, type PlayerState, RADIUS, slide, stepPlayer, TICK } from '../shared/player/sim.ts';
import { type Bot, createBots } from './bots.ts';
import { createLevels } from './levels/index.ts';
import type { LevelRun } from './levels/level.ts';
import { collideProps, createProps, type LiveProp, placeProp, stepProp } from './props.ts';
import { Notes } from './notes.ts';
import { Tuning } from './tuning.ts';

const RESUME_MS = 60_000;      // 断线后保留角色多久
const EMPTY_ROOM_MS = 120_000; // 空房间保留多久
const MAX_QUEUE = 20;          // 积压超过此数的旧指令直接丢弃，避免延迟越积越高
const CHAT_INTERVAL_MS = 300;
const FIXED_DAY = DEV_TOOLS || process.argv.includes('--dev') ? process.env.TIME_OF_DAY : undefined; // 测试用：固定在某个时刻
const CUSHION = 3;             // 指令断流后先攒够这么多再继续，之后就能吸收同等程度的网络抖动
const CUSHION_WAIT = 4;        // 但最多等这么多 tick
const CUSHION_MAX = 8;         // 积压超过此数就两倍速消化
const TRIM_EVERY = 60;         // 每这么多 tick 检查一次：缓冲始终用不完就缩短，免得延迟只增不减
const STARVE_TICKS = 15;       // 这么久没收到指令（切后台等）就按"无输入"继续模拟

interface Player {
  id: number; token: string; name: string;
  look: Look;        // 身上三个球的颜色，由别人用颜料笔改
  ws: WebSocket | null; leftAt: number;
  bot: Bot | null;   // 模拟玩家没有 ws，指令由它自己产生
  state: PlayerState; last: Command; queue: Command[];
  budget: number; starved: number;
  wait: number;      // 还可以再等几个 tick 来攒缓冲；0 = 正常消化
  spare: number;     // 本检查周期内队列最短时的长度
  talking: boolean;  // 正按着对讲机的通话键
  dropTicks: number; // 丢弃键已按住多久；0 = 未按
  chatAt: number;
}

export const send = (ws: WebSocket, msg: ServerMsg) => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg)); };
/** 跨网络部署时需要 STUN/TURN，例如 ICE_SERVERS='[{"urls":"stun:example.com"}]'；局域网不需要。 */
const ICE: unknown[] = JSON.parse(process.env.ICE_SERVERS ?? '[]');
const r3 = (v: number) => Math.round(v * 1000) / 1000;

export class Room {
  readonly code: string;
  emptySince = performance.now();
  private players = new Map<number, Player>();
  private world = new Map<number, PlayerState>(); // 只含在线玩家和模拟玩家
  private props = createProps();
  private levels: LevelRun[];
  private tuning: Tuning;
  private notes: Notes;
  private doors = new DoorState();
  private doorsAt = puzzleRooms.map(() => -Infinity); // 各解谜房的门上次开关是第几个 tick
  private speakers = new Map<string, number>();    // 各对讲机频道 → 正占用它的玩家（半双工）。普通对讲机的频道是空字符串
  private born = performance.now();
  private tickNo = 0;
  private botsAt = -Infinity;

  /** party：参与人数，各关据此决定规格。tuning：保存的参数存在哪里 */
  constructor(code: string, party: Party = 2, tuning = new Tuning(), notes = new Notes()) {
    this.code = code; this.tuning = tuning; this.notes = notes;
    this.levels = createLevels({
      party, tuned: (panel) => tuning.load(panel),
      props: this.props, tunable: DEV_TOOLS, broadcast: (msg) => this.broadcast(msg),
      teleport: (id, to) => { const p = this.players.get(id); if (p) this.moveTo(p, to); },
      setTilt: (board, gx, gz, size = 0) => {
        const i = boards.indexOf(board), old = this.doors.tilts[i];
        if (old.gx === gx && old.gz === gz && old.size === size) return;
        this.doors.setTilt(i, gx, gz, size);
        for (const b of this.props) if (b.asleep && probe(board, b.x, b.z).dist < b.r) b.asleep = false; // 停在上面的跟着动
      },
      isHatchOpen: (h) => this.doors.isOpen(hatches.indexOf(h)),
      setHatch: (h, open) => {
        const i = hatches.indexOf(h);
        if (this.doors.isOpen(i) === open) return;
        this.doors.setHatch(i, open);
        for (const b of this.props) b.asleep = false;
        this.broadcast({ t: 'hatches', open: this.doors.openHatches });
      },
    });
  }

  /** 加入或凭 token 恢复。房间满员返回 null。 */
  join(ws: WebSocket, name: string, token: string | null, invite: string | null = null): number | null {
    useDoors(this.doors);
    let p = token ? [...this.players.values()].find((q) => q.token === token) : undefined;
    if (p) {
      if (p.ws) { const old = p.ws; p.ws = null; send(old, { t: 'error', code: 'replaced' }); old.close(); }
    } else {
      if (!this.makeRoom()) return null;
      p = this.create(name);
    }
    if (!this.world.has(p.id) && !this.makeRoom()) return null; // 断线期间位置可能被占了
    p.ws = ws; p.name = name;
    p.queue = []; p.last.seq = 0; p.starved = 0; p.wait = 0; p.spare = Infinity;
    this.world.set(p.id, p.state);
    send(ws, { t: 'welcome', id: p.id, room: this.code, token: p.token, ice: ICE, invite, tunable: DEV_TOOLS });
    send(ws, { t: 'defaults', values: this.tuning.all() });
    if (DEV_TOOLS) send(ws, { t: 'notes', notes: this.notes.safeList() });
    send(ws, { t: 'doors', shut: this.doors.list });
    send(ws, { t: 'hatches', open: this.doors.openHatches });
    for (const l of this.levels) l.welcome((msg) => send(ws, msg));
    this.sendRoster();
    return p.id;
  }

  private create(name: string, bot: Bot | null = null): Player {
    let id = 1;
    while (this.players.has(id)) id++;
    const p: Player = {
      id, token: randomBytes(16).toString('hex'), name, look: startingLook(bot?.color ?? id - 1), ws: null, leftAt: 0, bot, state: createState(id),
      last: { seq: 0, buttons: 0, mx: 0, mz: 0, yaw: 0, pitch: 0 }, queue: [], budget: 0, starved: 0, wait: 0, spare: Infinity, dropTicks: 0, talking: false, chatAt: -Infinity,
    };
    this.players.set(id, p);
    return p;
  }

  get online() { return this.humans.map((p) => p.name); }
  private get humans() { return [...this.players.values()].filter((p) => p.ws); }

  /** 还有空位吗？满了就让最后一个模拟玩家离开。 */
  private makeRoom() {
    if (this.world.size < MAX_PLAYERS) return true;
    const bot = [...this.players.values()].findLast((p) => p.bot);
    if (bot) this.removeBot(bot);
    return !!bot;
  }

  private setBots(on: boolean) {
    const now = performance.now(), bots = [...this.players.values()].filter((p) => p.bot);
    if (now - this.botsAt < 500 || on === bots.length > 0) return;
    this.botsAt = now;
    if (!on) for (const p of bots) this.removeBot(p);
    else for (const bot of createBots().slice(0, MAX_PLAYERS - this.world.size)) {
      const p = this.create(bot.name, bot);
      bot.spawn(p.state);
      this.world.set(p.id, p.state);
    }
    this.sendRoster();
  }

  private removeBot(p: Player) {
    this.detach(p);
    this.players.delete(p.id);
  }

  /** 离场 */
  private detach(p: Player) {
    this.letGo(p);
    for (const l of this.levels) l.forget(p.id);
    this.world.delete(p.id);
  }

  private letGo(p: Player) {
    this.release(p, 0);
    const holder = this.players.get(p.state.held);
    if (holder) this.release(holder, 0);
  }

  leave(id: number, ws: WebSocket) {
    const p = this.players.get(id);
    if (!p || p.ws !== ws) return; // 已被新连接接管
    useDoors(this.doors);
    p.ws = null; p.leftAt = performance.now(); p.queue = [];
    this.detach(p);
    if (!this.humans.length) this.emptySince = p.leftAt;
    this.sendRoster();
  }

  receive(id: number, ws: WebSocket, msg: ClientMsg) {
    const p = this.players.get(id);
    if (!p || p.ws !== ws) return;
    useDoors(this.doors);
    if (msg.t === 'rtc') { // 语音连接的协商消息，原样转交
      const to = this.players.get(msg.to)?.ws;
      if (to && typeof msg.data === 'object') send(to, { t: 'rtc', from: id, data: msg.data });
      return;
    }
    if (msg.t === 'chat') return this.chat(p, msg.text);
    if (msg.t === 'bots') return DEV_TOOLS ? this.setBots(msg.on === true) : undefined;
    if (msg.t === 'save-tuning') return DEV_TOOLS ? this.saveTuning(ws, msg.panel, msg.values) : undefined;
    if (msg.t === 'note') return DEV_TOOLS ? this.editNote(msg.id, msg.note) : undefined;
    if (msg.t === 'goto') return DEV_TOOLS ? this.goTo(p, msg.x, msg.z) : undefined;
    if (msg.t === 'travel') return this.travel(p, msg.to);
    if (msg.t === 'hello' || msg.t === 'ping') return;
    if (msg.t !== 'c') { for (const l of this.levels) l.receive(msg, p); return; }
    if (!Array.isArray(msg.c)) return;
    for (const w of msg.c.slice(0, 60)) {
      const c = unpackCommand(w);
      if (c && c.seq > (p.queue.at(-1)?.seq ?? p.last.seq)) p.queue.push(c);
    }
    if (p.queue.length > MAX_QUEUE) p.queue.splice(0, p.queue.length - MAX_QUEUE);
  }

  /** 前往另一个环境 */
  private travel(p: Player, to: unknown) {
    if (Number.isInteger(to) && environments[to as number]) this.moveTo(p, arrival(to as number, p.id));
  }

  /** 大地图上点哪去哪（测试功能）。落在那里最低的能站的面上：屋里是地板而不是屋顶；正好点在墙上就挪到墙边 */
  private goTo(p: Player, x: unknown, z: unknown) {
    if (typeof x !== 'number' || typeof z !== 'number' || !Number.isFinite(x) || !Number.isFinite(z)) return;
    const e = environmentAt(x), reach = Math.min(e.edge, e.grid.half) - 1, clamp = (v: number) => Math.max(-reach, Math.min(reach, v));
    const landing = (x: number, z: number) => {
      let y = Math.max(WATER, terrainHeight(x, z));
      for (let again = true; again;) {
        again = false;
        for (const s of solidsNear(x, z)) if (s.y0 < y + p.state.h && s.y1 > y && probe(s, x, z).dist < 0.3) { y = s.y1; again = true; }
      }
      return { x, y, z };
    };
    const spots = [0, 0.7, 1.4, 2.1].flatMap((r) => (r ? [0, 1, 2, 3, 4, 5, 6, 7] : [0]).map((i) => landing(e.x + clamp(x - e.x + Math.cos(i * Math.PI / 4) * r), clamp(z + Math.sin(i * Math.PI / 4) * r))));
    const low = Math.min(...spots.map((s) => s.y));
    this.moveTo(p, spots.find((s) => s.y < low + 1.2)!); // 离点的地方最近的那个
  }

  /** 图钉存在服务器的文件里，所有房间共用一份；这个房间里的人马上看到 */
  private editNote(id: unknown, note: unknown) {
    this.notes.apply(id, note);
    this.broadcast({ t: 'notes', notes: this.notes.safeList() });
  }

  /** 瞬间移到某处。手里的东西留在原处，免得道具被带走后别人解不了谜。 */
  private moveTo(p: Player, to: { x: number; y: number; z: number }) {
    this.letGo(p);
    for (const q of this.world.values()) if (q.ride === p.id) q.ride = 0;
    Object.assign(p.state, to, { vx: 0, vy: 0, vz: 0, ride: 0, daze: 0, grounded: true, hang: 0 });
    p.state.airTop = p.state.y;
    for (const l of this.levels) l.forget(p.id);
  }

  private chat(p: Player, raw: unknown) {
    const now = performance.now(), text = typeof raw === 'string' ? [...raw.replace(/\p{C}/gu, '').trim()].slice(0, MAX_CHAT).join('') : '';
    if (!text || now - p.chatAt < CHAT_INTERVAL_MS) return;
    p.chatAt = now;
    // 隔音房间内外也收不到彼此的文字，否则隔着玻璃就能看到气泡
    const here = roomAt(p.state.x, p.state.y, p.state.z);
    for (const q of this.players.values()) if (q.ws && (roomAt(q.state.x, q.state.y, q.state.z) === here || this.onAir(p, q))) send(q.ws, { t: 'chat', id: p.id, text });
  }

  /** 两人各拿着对讲机，p 说的话能传到 q 手里 */
  private onAir(p: Player, q: Player) {
    const from = propSpawns[-p.state.holding - 1], to = propSpawns[-q.state.holding - 1];
    return !!from && !!to && hears(from, to) && radioRoomAt(p.state.x, p.state.y, p.state.z) === radioRoomAt(q.state.x, q.state.y, q.state.z);
  }

  expired(now: number) { return !this.humans.length && now - this.emptySince > EMPTY_ROOM_MS; }

  /** now：这个 tick 按计划应发生的时刻。定时器不准，一次可能补跑几个 tick，不能用实际时刻给快照计时。 */
  tick(now = performance.now()) {
    const { humans } = this;
    if (!humans.length) return;
    useDoors(this.doors);
    const scene = { humans, props: this.props };
    for (const p of this.players.values()) {
      if (p.bot) { this.stepBot(p, p.bot, scene); continue; }
      if (!p.ws) {
        if (performance.now() - p.leftAt > RESUME_MS) this.players.delete(p.id);
        continue;
      }
      // 每 tick 只发放略多于 1 步的预算：允许网络抖动后追赶，但无法靠多发指令加速
      p.budget = Math.min(p.budget + 1.02, MAX_QUEUE);
      p.starved = p.queue.length ? 0 : p.starved + 1;
      for (let n = this.due(p); n > 0 && p.queue.length && p.budget >= 1; n--) this.step(p, p.queue.shift()!);
      if (p.starved > STARVE_TICKS && p.budget >= 1) this.step(p, { ...p.last, mx: 0, mz: 0, buttons: p.last.buttons & ~(Btn.Jump | Btn.Use) });
    }
    for (const s of this.world.values()) if (!s.held) this.placeCarried(s);
    for (const b of this.props) if (!b.holder) stepProp(b, this.world.values());
    collideProps(this.props, this.world);
    this.tickNo++;
    this.freeEmptyRooms();
    for (const l of this.levels) l.tick(this.tickNo);
    if (this.tickNo % SNAPSHOT_EVERY === 0) this.sendSnapshots(now);
  }

  private stepBot(p: Player, bot: Bot, scene: { humans: Player[]; props: LiveProp[] }) {
    this.step(p, bot.think(p.state, scene));
    if (!bot.say) return;
    for (const q of scene.humans) if (Math.hypot(q.state.x - p.state.x, q.state.z - p.state.z) < 25) send(q.ws!, { t: 'chat', id: p.id, text: bot.say });
    bot.say = null;
  }

  /** 本 tick 执行几条指令。指令成批到达，要匀速执行，否则别人看到的动作会一顿一顿。 */
  private due(p: Player) {
    const n = p.queue.length;
    if (!n) { p.wait = CUSHION_WAIT; p.spare = 0; return 0; }
    if (p.wait && n < CUSHION) { p.wait--; return 0; }
    p.wait = 0;
    p.spare = Math.min(p.spare, n - 1);
    let count = n > CUSHION_MAX ? 2 : 1;
    if (this.tickNo % TRIM_EVERY === 0) {
      if (p.spare >= CUSHION) count = 2;
      p.spare = Infinity;
    }
    return count;
  }

  /** 按下解谜房的门按钮：关门开始解谜，或开门中止 */
  private toggleDoors(i: number) {
    if (this.tickNo - this.doorsAt[i] < SLIDE_SECONDS * TICK) return; // 门还在滑动
    this.setDoors(i, !this.doors.isShut(i));
  }

  private setDoors(i: number, shut: boolean) {
    const room = puzzleRooms[i];
    this.doorsAt[i] = this.tickNo;
    this.doors.set(i, shut);
    this.broadcast({ t: 'doors', shut: this.doors.list });
    for (const l of this.levels) l.doors(room, shut);
    if (!shut) return;
    // 门开着时道具可以被带走，关门时要收回来，否则这一局可能缺东西；还在原来那一间里的不动
    const own = layouts.find((l) => l.puzzleRooms.includes(room))!.props;
    for (const b of this.props) {
      b.asleep = false; // 停在门洞里的会被门推开
      if (!own.includes(propSpawns[b.id - 1])) continue;
      const { spawn: at } = b, y = at.y ?? terrainHeight(at.x, at.z) + b.r, home = room.rooms.find((r) => inZone(r, at.x, y, at.z));
      if (home && inZone(home, b.x, b.y, b.z)) continue;
      const owner = this.players.get(b.holder);
      if (owner) this.release(owner, 0);
      Object.assign(b, { x: at.x, y, z: at.z, vx: 0, vy: 0, vz: 0, yaw: at.yaw ?? 0, on: false });
    }
  }

  /** 能按到门按钮的那几间里没人了（掉线或去了别处）：把门打开，否则外面的人再也进不去 */
  private freeEmptyRooms() {
    for (const i of this.doors.list) {
      const { rooms, buttons } = puzzleRooms[i], inside = rooms.filter((r) => buttons.some((b) => inZone(r, b.x, b.y, b.z)));
      if (![...this.world.values()].some((s) => inside.some((r) => inZone(r, s.x, s.y + 0.1, s.z)))) this.setDoors(i, false);
    }
  }

  /** 穿过转门，到它的另一侧。不让带东西：手里的物品或队友留在来的那一侧、门的旁边。 */
  private passTurnstile(p: Player, index: number) {
    const s = p.state, door = turnstiles[index];
    this.dropBeside(p, door);
    for (const q of this.world.values()) if (q.ride === p.id) q.ride = 0; // 踩在头上的人不跟着过去
    const room = door.hx - RADIUS, z = door.z - Math.sign(s.z - door.z) * (door.hz + RADIUS + 0.2); // 离远一点，不会被转着的门翼扫到
    const x = Math.max(door.x - room, Math.min(door.x + room, s.x)), y = Math.max(door.y, terrainHeight(x, z));
    Object.assign(s, { x, y, z, vx: 0, vy: 0, vz: 0, ride: 0, grounded: true, airTop: y });
    this.broadcast({ t: 'spin', door: index });
  }

  private dropBeside(p: Player, door: Turnstile) {
    const s = p.state;
    if (!s.holding) return;
    const target = s.holding, out = s.z < door.z ? -1 : 1;
    this.release(p, 0);
    if (target < 0) {
      const b = this.props[-target - 1];
      Object.assign(b, { x: door.x + door.aside * (door.hx + 0.3 + b.r), y: s.y + b.r + 0.7, z: door.z + out * (0.35 + b.r), vx: 0, vy: 1, vz: out * 0.8, asleep: false });
    } else {
      const o = this.world.get(target);
      if (!o) return;
      const x = door.x + door.aside * (door.hx + 0.5), z = door.z + out * 0.6;
      Object.assign(o, { x, y: Math.max(s.y, terrainHeight(x, z)), z, vx: 0, vy: 0, vz: 0 });
    }
  }

  private step(p: Player, cmd: Command) {
    const before = p.last.buttons, pressed = (b: number) => (cmd.buttons & ~before & b) !== 0;
    p.budget--;
    p.last = cmd;
    if (p.state.held && pressed(Btn.Jump)) { // 跳一下就能挣脱
      this.release(this.players.get(p.state.held)!, 0);
      p.state.vy = 3;
    }
    if (!p.state.daze) this.interact(p, cmd, pressed);
    const s = p.state, { x, y, z } = s, h = s.h;
    stepPlayer(s, cmd, this.world, this.props);
    for (const l of this.levels) l.step(p, cmd);
    if (s.daze && s.holding) this.release(p, 0); // 摔晕了会松手
    // 头顶高度的变化（含蹲起）也要传给上面的人；重生瞬移除外
    const dx = s.x - x, dy = s.y + s.h - y - h, dz = s.z - z;
    if (Math.abs(dx) + Math.abs(dy) + Math.abs(dz) < 2) carryRiders(s, dx, dy, dz, this.world);
  }

  private interact(p: Player, cmd: Command, pressed: (b: number) => boolean) {
    const s = p.state;
    // 挂在铆钉上，或正要抓住铆钉：由 sim.ts 处理
    const rivet = s.hang > 0 || (!s.holding && !s.held && pickRivet({ x: s.x, y: s.y + eyeHeight(s.h), z: s.z }, cmd.yaw, cmd.pitch) >= 0);
    if (pressed(Btn.Use) && !rivet && (!p.bot || p.bot.grabs || s.holding)) {
      const door = s.held ? -1 : pickTurnstile(s, cmd.yaw, cmd.pitch), button = pickDoorButton(s, cmd.yaw, cmd.pitch), level = s.held || p.bot ? -1 : pickLevel(s, cmd.yaw, cmd.pitch);
      if (door >= 0) this.passTurnstile(p, door); // 先于抓取：抓取的准星有容差，会误抓到头上或旁边的人
      else if (button >= 0) this.toggleDoors(button);
      else if (level >= 0) { this.broadcast({ t: 'warp', level }); this.moveTo(p, levelArrival(LEVEL_BUTTONS[level].level, p.id)); }
      else if (this.levels.some((l) => l.use(p, cmd))) { /* 关卡的机关已经处理 */ }
      else if (s.holding < 0) this.useTool(p, cmd);
      else if (!s.holding) this.grab(p, pickTarget(s, cmd.yaw, cmd.pitch, this.world.values(), this.props));
    }
    if (!(cmd.buttons & Btn.Use)) this.stopTalking(p);
    if (pressed(Btn.Drop) && s.holding) p.dropTicks = 1;
    else if (p.dropTicks && cmd.buttons & Btn.Drop) p.dropTicks++;
    else if (p.dropTicks) this.release(p, Math.min(1, p.dropTicks / TICK / WINDUP));
  }

  private useTool(p: Player, cmd: Command) {
    const prop = this.props[-p.state.holding - 1];
    if (prop.spawn.kind === 'brush') this.paint(p, prop, cmd);
    if (prop.spawn.kind === 'torch') prop.on = !prop.on;
    const net = prop.spawn.net ?? '';
    if (isRadio(prop.spawn.kind) && !this.speakers.has(net)) { this.speakers.set(net, p.id); p.talking = prop.on = true; }
  }

  /** 颜料笔：蘸颜料，或给别人身上的一个球上色 */
  private paint(p: Player, brush: LiveProp, { yaw, pitch }: Command) {
    const others = [...this.world.values()].map((s) => { const q = this.players.get(s.id)!; return { ...s, yaw: q.last.yaw, look: q.look }; });
    const use = useBrush({ ...p.state, yaw }, pitch, brush.dye, others);
    if (!use) return;
    if ('dip' in use) { brush.dye = use.dip; return; }
    this.players.get(use.paint)!.look[use.part] = brush.dye;
    this.sendRoster();
  }

  private stopTalking(p: Player) {
    if (!p.talking) return;
    p.talking = false;
    for (const [net, id] of this.speakers) if (id === p.id) this.speakers.delete(net);
    const prop = this.props[-p.state.holding - 1];
    if (prop) prop.on = false;
  }

  private grab(p: Player, target: number) {
    if (target < 0) {
      const b = this.props[-target - 1], owner = this.players.get(b.holder);
      if (owner) this.release(owner, 0); // 从别人手里抢过来
      b.holder = p.id;
    } else if (target > 0) {
      const t = this.world.get(target)!, owner = this.players.get(t.held);
      if (isAbove(p.state, target, this.world)) return; // 不能抱起正托着自己的人
      if (owner) this.release(owner, 0);
      t.held = p.id; t.ride = 0;
    } else return;
    p.state.holding = target;
  }

  /** 松手。power 0 = 轻放，1 = 全力扔出（只对物品有效，队友一律放到身前）。 */
  private release(p: Player, power: number) {
    const s = p.state, target = s.holding, { yaw, pitch } = p.last;
    p.dropTicks = 0;
    this.stopTalking(p);
    if (!target) return;
    if (target > 0) {
      const o = this.world.get(target);
      if (o) {
        o.held = 0; o.vx = s.vx; o.vy = 0; o.vz = s.vz;
        for (let i = 0; i < 4; i++) slide(o, -Math.sin(yaw) * RADIUS * 0.6, -Math.cos(yaw) * RADIUS * 0.6); // 分步走，不会放到墙的另一边
      }
    } else {
      const b = this.props[-target - 1];
      const canKick = s.grounded && !s.held && !s.daze && !isSwimming(s) && !(p.last.buttons & Btn.Sit);
      const how: Launch = s.lift > 0.5 ? 'throw' : power * WINDUP >= LONG_PRESS && canKick ? 'kick' : 'lob';
      if (how === 'kick') { // 从脚前踢出
        placeProp(b, s, { x: s.x - Math.sin(yaw) * (0.35 + b.r), y: s.y + b.r + 0.08, z: s.z - Math.cos(yaw) * (0.35 + b.r) });
      }
      const v = launchVelocity(how, power, yaw, pitch);
      b.holder = 0; b.yaw = yaw;
      b.vx = s.vx + v.x; b.vy = Math.max(0, s.vy) + v.y; b.vz = s.vz + v.z;
    }
    s.holding = 0; s.lift = 0;
  }

  /** 把 carrier 抱着的东西放到位；被抱的人自己也可能抱着别人，所以递归。 */
  private placeCarried(carrier: PlayerState) {
    const { holding } = carrier;
    if (!holding) return;
    const c = { ...carrier, yaw: this.players.get(carrier.id)!.last.yaw };
    if (holding < 0) {
      const b = this.props[-holding - 1];
      b.yaw = c.yaw;
      return placeProp(b, carrier, carryPoint(c, b.r, b.spawn.kind !== 'ball'));
    }
    const s = this.world.get(holding)!, { x, y, z } = s, to = carryPoint(c, 0);
    // 从搬运者的位置滑向目标点，碰到墙就停，所以不会被塞进墙里
    // 先按搬运者头顶的天花板压低，否则头会卡进屋顶，再被横着挤出房间
    s.x = carrier.x; s.z = carrier.z; s.y = carrier.y;
    s.y = Math.max(carrier.y, Math.min(to.y, ceiling(s) - s.h));
    for (let i = 0; i < 4; i++) slide(s, (to.x - carrier.x) / 4, (to.z - carrier.z) / 4);
    s.y = Math.max(carrier.y, Math.min(s.y, ceiling(s) - s.h));
    carryRiders(s, s.x - x, s.y - y, s.z - z, this.world);
    this.placeCarried(s);
  }

  private sendSnapshots(now: number) {
    const wire: WirePlayer[] = [];
    for (const [id, s] of this.world) {
      const { yaw, pitch, buttons } = this.players.get(id)!.last;
      wire.push([id, r3(s.x), r3(s.y), r3(s.z), r3(yaw), r3(pitch), r3(s.h), buttons, s.hang ? 2 : s.grounded ? 1 : 0, s.ride, s.held, s.holding, r3(s.lift)]);
    }
    const props = this.props.map((b): WireProp => [b.id, r3(b.x), r3(b.y), r3(b.z), b.holder, r3(b.yaw), b.dye || (b.on ? 1 : 0)]);
    const day = FIXED_DAY ? Number(FIXED_DAY) : Math.round(((performance.now() - this.born) / 60_000 / DAY_MINUTES + 0.1) % 1 * 1e4) / 1e4;
    const time = r3(now), tilt = this.doors.tilts.flatMap(({ gx, gz, size }) => [gx, gz, size].map((v) => Math.round(v * 1e5) / 1e5));
    for (const p of this.humans) {
      send(p.ws!, { t: 's', time, ack: p.last.seq, you: p.state, p: wire, b: props, tilt, day });
    }
  }

  /** 把某个参数面板的值存成默认值。已经开着的别的房间不受影响，新建的房间才用 */
  private saveTuning(ws: WebSocket, panel: unknown, values: unknown) {
    if (!isPanel(panel)) return;
    const ok = this.tuning.save(panel, values);
    if (ok) this.broadcast({ t: 'defaults', values: this.tuning.all() });
    send(ws, { t: 'saved', panel, ok });
  }

  private broadcast(msg: ServerMsg) { for (const p of this.humans) send(p.ws!, msg); }

  private sendRoster() {
    const online = [...this.players.values()].filter((p) => p.ws || p.bot);
    const msg: ServerMsg = { t: 'roster', players: online.map(({ id, name, look, bot }) => ({ id, name, look, ...(bot && { bot: true as const }) })) };
    for (const p of this.humans) send(p.ws!, msg);
  }
}

export class Rooms {
  private rooms = new Map<string, Room>();
  private party: Party; private tuning: Tuning; private notes: Notes;

  constructor(party: Party = 2, tuning = new Tuning(), notes = new Notes()) { this.party = party; this.tuning = tuning; this.notes = notes; }

  create(): Room {
    const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
    let code: string;
    do code = Array.from({ length: 4 }, () => letters[randomInt(letters.length)]).join(''); while (this.rooms.has(code));
    const room = new Room(code, this.party, this.tuning, this.notes);
    this.rooms.set(code, room);
    return room;
  }

  get(code: string) { return this.rooms.get(code.toUpperCase()); }

  /** 各房间的在线真人，供启动器显示 */
  summary() { return [...this.rooms.values()].map((r) => ({ code: r.code, players: r.online })); }

  tick(now: number) {
    for (const room of this.rooms.values()) {
      room.tick(now);
      if (room.expired(now)) this.rooms.delete(room.code);
    }
  }
}

export function cleanName(name: unknown) {
  const n = typeof name === 'string' ? [...name.replace(/\p{C}/gu, '').trim()].slice(0, 12).join('') : '';
  return n || '无名旅人';
}

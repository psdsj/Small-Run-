import { type ClientMsg, type ErrorCode, PROTOCOL_VERSION, type ServerMsg } from '../../../shared/protocol.ts';

export interface Profile { name: string; color: number }
export interface NetEvents {
  message(msg: ServerMsg): void;
  /** 意外断线，正在自动重连 */
  lost(): void;
  /** 连接彻底结束 */
  closed(reason: ErrorCode | 'unreachable'): void;
}

const RETRY_LIMIT = 12;

/** WebSocket 连接：握手、断线自动重连（凭 token 取回原角色）、延迟测量。 */
export class Net {
  rtt = 0;
  private ws: WebSocket | null = null;
  private room: string | null;
  private token: string | null = null;
  private retries = 0;
  private done = false;
  private everJoined = false;
  private pingTimer = 0;
  private pings: number[] = []; // 还没收到回应的 ping 的发出时刻
  private profile: Profile;
  private events: NetEvents;
  private lag: number;

  /** lag：人为增加的往返延迟（毫秒），用于调试 */
  constructor(profile: Profile, room: string | null, events: NetEvents, lag = 0) {
    this.profile = profile; this.room = room; this.events = events; this.lag = lag;
    if (room) this.token = sessionStorage.getItem(`token:${room}`);
    this.connect();
    this.pingTimer = window.setInterval(() => this.ping(), 1000);
  }

  /** 当前往返延迟（毫秒）；断线或还没测到时为 null。网络卡住、回应迟迟不来时，数值跟着等待时间上涨。 */
  get latency() {
    if (this.ws?.readyState !== WebSocket.OPEN || !this.rtt) return null;
    return Math.max(this.rtt, this.pings.length ? performance.now() - this.pings[0] : 0);
  }

  private ping() {
    if (this.ws?.readyState !== WebSocket.OPEN) return;
    const n = performance.now();
    this.pings.push(n);
    this.send({ t: 'ping', n });
  }

  send(msg: ClientMsg) {
    const ws = this.ws, data = JSON.stringify(msg);
    if (ws?.readyState !== WebSocket.OPEN) return;
    if (this.lag) setTimeout(() => ws.readyState === WebSocket.OPEN && ws.send(data), this.lag / 2);
    else ws.send(data);
  }

  close() {
    this.done = true;
    clearInterval(this.pingTimer);
    this.ws?.close();
  }

  private connect() {
    const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
    this.ws = ws; this.rtt = 0; this.pings = [];
    ws.onopen = () => this.send({ t: 'hello', v: PROTOCOL_VERSION, ...this.profile, room: this.room, token: this.token });
    ws.onmessage = (e) => {
      const msg = JSON.parse(e.data) as ServerMsg;
      if (this.lag) setTimeout(() => this.handle(msg), this.lag / 2); else this.handle(msg);
    };
    ws.onclose = () => {
      if (this.done || ws !== this.ws) return;
      if (!this.everJoined || ++this.retries > RETRY_LIMIT) return this.finish('unreachable');
      if (this.retries === 1) this.events.lost();
      setTimeout(() => { if (!this.done) this.connect(); }, Math.min(4000, 300 * 1.6 ** this.retries));
    };
  }

  private handle(msg: ServerMsg) {
    if (this.done) return;
    if (msg.t === 'pong') {
      this.rtt = Math.max(0.1, performance.now() - msg.n); // 0 留给"还没测到"
      this.pings = this.pings.filter((n) => n > msg.n);
      return;
    }
    if (msg.t === 'error') return this.finish(msg.code);
    if (msg.t === 'welcome') {
      this.room = msg.room; this.token = msg.token; this.retries = 0; this.everJoined = true;
      sessionStorage.setItem(`token:${msg.room}`, msg.token);
      this.ping(); // 不等下一秒，进房就有数值
    }
    this.events.message(msg);
  }

  private finish(reason: ErrorCode | 'unreachable') {
    this.close();
    this.events.closed(reason);
  }
}

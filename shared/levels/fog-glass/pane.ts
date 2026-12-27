// 玻璃：起雾（凝结）、手指书写、布擦拭。服务器推进并判定，客户端用同一份代码还原笔迹。
// 可调参数都在 config.ts。
import { defaultConfig, FOG_SIDE, type GlassConfig } from './config.ts';
import { GLASS, inside } from './layout.ts';
import { lookDir } from '../../player/interact.ts';
import { Btn, DT } from '../../player/sim.ts';

export const CELL_SIZE = 0.1, INK_RES = 100; // 水膜 10cm 一格；笔迹 1cm 一格
export const FILM_W = Math.round(GLASS.w / CELL_SIZE), FILM_H = Math.round(GLASS.h / CELL_SIZE);
export const INK_W = Math.round(GLASS.w * INK_RES), INK_H = Math.round(GLASS.h * INK_RES);

export const FINGER = 0, CLOTH = 1;
const SOFT = 0.008; // 笔画边缘的过渡宽度
/** [u0, v0, u1, v1, FINGER|CLOTH, 半径]，毫米整数，两端据此得到完全相同的笔迹。u 沿 +Z，v 向上 */
export type Stroke = [number, number, number, number, number, number];

/** 按着哪些键时手贴在玻璃上：空手时左右键各伸一只手，都能写；拿着布只有左键能擦，右键是放下。 */
export const touchButtons = (holding: number) => (holding ? Btn.Use : Btn.Use | Btn.Drop);

/** 从眼睛沿视线摸到玻璃的位置（米）；够不到、或不在起雾的那一侧则为 null。 */
export function glassHit(eye: { x: number; y: number; z: number }, yaw: number, pitch: number, reach: number) {
  if (!inside(eye) || (eye.x - GLASS.x) * FOG_SIDE < 0) return null;
  const d = lookDir(yaw, pitch), side = eye.x < GLASS.x ? -1 : 1, x = GLASS.x + side * GLASS.half, t = (x - eye.x) / d.x;
  if (d.x * side >= 0 || t < 0 || t > reach) return null;
  const y = eye.y + d.y * t, z = eye.z + d.z * t, u = z - GLASS.z + GLASS.w / 2, v = y - GLASS.y;
  return u < 0 || u > GLASS.w || v < 0 || v > GLASS.h ? null : { x, y, z, u, v };
}

export interface Source { side: number; u: number; v: number }
/** 道具正对玻璃的位置；离玻璃超过 near 则为 null，不起作用。 */
export function sourceAt(p: { x: number; y: number; z: number }, near: number): Source | null {
  if (!inside(p)) return null;
  const u = p.z - GLASS.z + GLASS.w / 2, v = p.y - GLASS.y, cu = Math.max(0, Math.min(GLASS.w, u)), cv = Math.max(0, Math.min(GLASS.h, v));
  const d = Math.hypot(Math.abs(p.x - GLASS.x) - GLASS.half, u - cu, v - cv);
  return d <= near ? { side: p.x < GLASS.x ? -1 : 1, u: cu, v: cv } : null;
}

// ---------- 起雾 ----------
// 暖湿的一侧遇上另一侧变冷的玻璃才会凝结，所以热水壶和冰块必须同时在玻璃两侧的近处。
// 三个阶段：两件都就位 → 起雾；任一件离开 → 停留 holdSeconds；之后在 fadeSeconds 内散去。
export class Pane {
  readonly film = new Float32Array(FILM_W * FILM_H); // 水膜厚度，1 = 凝满
  readonly ink = new Uint8Array(INK_W * INK_H);      // 手指划过的地方，不再起雾，直到用布擦掉
  config: GlassConfig;
  hot = false; cold = false;  // 两件道具是否就位
  hold = 0;                   // 还会停留多久（秒）

  constructor(config = defaultConfig()) { this.config = config; }

  /** 推进一个 tick。 */
  step(hot: Source | null, ice: Source | null) {
    const { film, config: c } = this;
    this.hot = hot?.side === FOG_SIDE; this.cold = ice?.side === -FOG_SIDE;
    if (this.hot && this.cold) {
      this.hold = c.holdSeconds;
      const u = (hot!.u + ice!.u) / 2, v = (hot!.v + ice!.v) / 2; // 从两件道具之间开始蔓延
      const far = Math.hypot(Math.max(u, GLASS.w - u) - CELL_SIZE / 2, Math.max(v, GLASS.h - v) - CELL_SIZE / 2); // 最远一格的中心，恰好用时 fogSeconds
      for (let i = 0; i < film.length; i++) {
        const d = Math.min(1, Math.hypot((i % FILM_W + 0.5) * CELL_SIZE - u, (Math.floor(i / FILM_W) + 0.5) * CELL_SIZE - v) / far);
        film[i] = Math.min(1, film[i] + DT / c.fogSeconds * (d + (1 - d) / c.edgeSpeed));
      }
    } else if (this.hold > 0) this.hold = Math.min(this.hold, c.holdSeconds) - DT;
    else for (let i = 0; i < film.length; i++) if (film[i]) film[i] = Math.max(0, film[i] - DT / c.fadeSeconds);
  }

  /** 测试用：不用道具，整面立刻凝满，笔迹清空；之后照常停留、消散。 */
  fill() { this.film.fill(1); this.ink.fill(0); this.hold = this.config.holdSeconds; }

  /** 只看手指下的那一格：看得见雾的地方就能写，不必等整面凝满。 */
  canWrite(u: number, v: number) {
    const i = Math.min(FILM_W - 1, Math.floor(u / CELL_SIZE)), j = Math.min(FILM_H - 1, Math.floor(v / CELL_SIZE));
    return this.film[j * FILM_W + i] > this.config.minFilm;
  }

  /** 画一笔或擦一下。重复执行结果不变。 */
  apply([a, b, c, d, tool, mm]: Stroke) {
    const r = mm / 1000, u0 = a / 1000, v0 = b / 1000, du = (c - a) / 1000, dv = (d - b) / 1000, len2 = du * du + dv * dv;
    const stamp = (w: number, h: number, size: number, r: number, paint: (i: number, distance: number) => void) => {
      const lo = (p: number, q: number) => Math.max(0, Math.floor((Math.min(p, p + q) - r) / size));
      const hi = (p: number, q: number, n: number) => Math.min(n - 1, Math.ceil((Math.max(p, p + q) + r) / size));
      for (let j = lo(v0, dv); j <= hi(v0, dv, h); j++) for (let i = lo(u0, du); i <= hi(u0, du, w); i++) {
        const x = (i + 0.5) * size - u0, y = (j + 0.5) * size - v0, t = len2 ? Math.max(0, Math.min(1, (x * du + y * dv) / len2)) : 0;
        const distance = Math.hypot(x - du * t, y - dv * t);
        if (distance < r) paint(j * w + i, distance);
      }
    };
    if (tool === FINGER) {
      stamp(INK_W, INK_H, 1 / INK_RES, r + SOFT, (i, distance) => { this.ink[i] = Math.max(this.ink[i], Math.round(255 * Math.min(1, (r + SOFT - distance) / (SOFT * 2)))); });
    } else {
      stamp(INK_W, INK_H, 1 / INK_RES, r, (i) => { this.ink[i] = 0; });
      stamp(FILM_W, FILM_H, CELL_SIZE, r, (i) => { this.film[i] = 0; });
    }
  }
}

// ---------- 传输 ----------
export const packFilm = (film: Float32Array) => { let s = ''; for (const f of film) s += String.fromCharCode(48 + Math.round(f * 40)); return s; };
export const unpackFilm = (s: string, film: Float32Array) => { for (let i = 0; i < film.length; i++) film[i] = (s.charCodeAt(i) - 48) / 40; };

/** 笔迹大部分是空白，用"值、长度"压缩。 */
export function packInk(ink: Uint8Array) {
  let s = '';
  for (let i = 0; i < ink.length;) {
    let n = 1;
    while (n < 255 && ink[i + n] === ink[i]) n++;
    s += String.fromCharCode(ink[i], n); i += n;
  }
  return btoa(s);
}
export function unpackInk(packed: string, ink: Uint8Array) {
  const s = atob(packed);
  for (let k = 0, i = 0; k < s.length; k += 2) { const n = s.charCodeAt(k + 1); ink.fill(s.charCodeAt(k), i, i + n); i += n; }
}

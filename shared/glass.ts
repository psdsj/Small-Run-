// 第一关的玻璃：起雾（凝结）、手指书写、布擦拭。服务器推进并判定，客户端用同一份代码还原笔迹。
import { GLASS, roomAt } from './level.ts';
import { lookDir } from './interact.ts';
import { DT, TICK } from './sim.ts';

export const FOG_SECONDS = 5;      // 两件道具都贴近后，从透明到可以书写所需的时间
const TOUCH_REACH = 1.5;           // 从眼睛到玻璃，多远以内摸得到
const NEAR = 0.9, FAR = 1.6;       // 道具离玻璃 NEAR 以内全力生效，超过 FAR 无效

export const CELL_SIZE = 0.1, INK_RES = 100; // 水膜 10cm 一格；笔迹 1cm 一格
export const FILM_W = Math.round(GLASS.w / CELL_SIZE), FILM_H = Math.round(GLASS.h / CELL_SIZE);
export const INK_W = Math.round(GLASS.w * INK_RES), INK_H = Math.round(GLASS.h * INK_RES);

export const FINGER = 0, CLOTH = 1;
const FINGER_R = 0.014, CLOTH_R = 0.14, SOFT = 0.008;
/** [u0, v0, u1, v1, FINGER|CLOTH]，毫米整数，两端据此得到完全相同的笔迹。u 沿 +Z，v 向上 */
export type Stroke = [number, number, number, number, number];

/** 从眼睛沿视线摸到玻璃的位置（米）；够不到则为 null。 */
export function glassHit(eye: { x: number; y: number; z: number }, yaw: number, pitch: number) {
  if (!roomAt(eye.x, eye.y, eye.z)) return null;
  const d = lookDir(yaw, pitch), side = eye.x < 0 ? -1 : 1, t = (side * GLASS.half - eye.x) / d.x;
  if (d.x * side >= 0 || t < 0 || t > TOUCH_REACH) return null;
  const y = eye.y + d.y * t, z = eye.z + d.z * t, u = z - GLASS.z + GLASS.w / 2, v = y - GLASS.y;
  return u < 0 || u > GLASS.w || v < 0 || v > GLASS.h ? null : { x: side * GLASS.half, y, z, u, v };
}

export interface Source { power: number; side: number; u: number; v: number }
/** 道具对玻璃的作用强度（0–1）与正对的位置。 */
export function sourceAt(p: { x: number; y: number; z: number }): Source | null {
  if (!roomAt(p.x, p.y, p.z)) return null;
  const u = p.z - GLASS.z + GLASS.w / 2, v = p.y - GLASS.y, cu = Math.max(0, Math.min(GLASS.w, u)), cv = Math.max(0, Math.min(GLASS.h, v));
  const d = Math.hypot(Math.abs(p.x) - GLASS.half, u - cu, v - cv), power = Math.max(0, Math.min(1, (FAR - d) / (FAR - NEAR)));
  return power ? { power, side: p.x < 0 ? -1 : 1, u: cu, v: cv } : null;
}

// ---------- 凝结 ----------
// 空气的露点高于玻璃温度时水汽凝结，反之蒸发，速率正比于两者饱和水汽压之差。
// 热水壶带来水汽（露点 10→24℃），也略微烤热玻璃（+5℃）；冰块让玻璃降温（−9℃）。
// 因此单有一件都不会起雾：只有水壶时玻璃 25℃ > 露点 24℃，只有冰块时玻璃 11℃ > 露点 10℃。
const saturation = (c: number) => 6.112 * Math.exp(17.62 * c / (243.12 + c)); // Magnus 公式，hPa
const excess = (heat: number, cold: number) => saturation(10 + 14 * heat) - saturation(20 + 5 * heat - 9 * cold);
const CHARGE = 0.15, RELAX = 40;    // 道具靠近时升降温的时间常数；拿开后余温余湿消散的时间常数（秒）
const EVAPORATE = 0.0013;          // 静止空气里蒸发比凝结慢得多
const EDGE = 0.6;                  // 雾从道具正对处先起；最远处的凝结速度是那里的几成
const toward = (now: number, goal: number) => now + (goal - now) * (1 - Math.exp(-DT / (goal > now ? CHARGE : RELAX)));
/** 由 FOG_SECONDS 反推凝结系数：一方已就位、另一方刚到时，最慢的一格恰好用这么久凝满。 */
const CONDENSE = (() => {
  let heat = 0, sum = 0;
  for (let i = 0; i < FOG_SECONDS * TICK; i++) { heat = toward(heat, 1); sum += Math.max(0, excess(heat, 1)) * EDGE * DT; }
  return 1 / sum;
})();

export class Pane {
  readonly film = new Float32Array(FILM_W * FILM_H); // 水膜厚度，1 = 凝满
  readonly ink = new Uint8Array(INK_W * INK_H);      // 手指留下的油迹，这里不挂水珠；雾散了也在，再起雾会重新显出来
  heat = 0; cold = 0;
  /** 水珠够大，可以书写。凝满时变为真，雾散得差不多时变为假。 */
  ready = false;
  private focus = { u: GLASS.w / 2, v: GLASS.h / 2 };

  /** 推进一个 tick。冷热在同一侧时互相抵消，不会起雾。 */
  step(hot: Source | null, ice: Source | null) {
    if (hot && ice && hot.side === ice.side) hot = ice = null;
    this.heat = toward(this.heat, hot?.power ?? 0);
    this.cold = toward(this.cold, ice?.power ?? 0);
    if (hot && ice) this.focus = { u: (hot.u + ice.u) / 2, v: (hot.v + ice.v) / 2 };
    const e = excess(this.heat, this.cold), { film, focus } = this;
    const far = Math.hypot(Math.max(focus.u, GLASS.w - focus.u), Math.max(focus.v, GLASS.h - focus.v)) - CELL_SIZE * 0.7; // 最远一格的中心
    let sum = 0;
    for (let i = 0; i < film.length; i++) {
      if (e > 0) {
        const d = Math.hypot((i % FILM_W + 0.5) * CELL_SIZE - focus.u, (Math.floor(i / FILM_W) + 0.5) * CELL_SIZE - focus.v);
        film[i] = Math.min(1, film[i] + e * CONDENSE * (1 - (1 - EDGE) * d / far) * DT);
      } else if (film[i]) film[i] = Math.max(0, film[i] + e * EVAPORATE * DT);
      sum += film[i];
    }
    const mean = sum / film.length;
    if (mean > 0.9999) this.ready = true; else if (mean < 0.35) this.ready = false;
  }

  canWrite(u: number, v: number) {
    const i = Math.min(FILM_W - 1, Math.floor(u / CELL_SIZE)), j = Math.min(FILM_H - 1, Math.floor(v / CELL_SIZE));
    return this.ready && this.film[j * FILM_W + i] > 0.35;
  }

  /** 画一笔或擦一下。重复执行结果不变。 */
  apply([a, b, c, d, tool]: Stroke) {
    const u0 = a / 1000, v0 = b / 1000, du = (c - a) / 1000, dv = (d - b) / 1000, len2 = du * du + dv * dv;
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
      stamp(INK_W, INK_H, 1 / INK_RES, FINGER_R + SOFT, (i, distance) => { this.ink[i] = Math.max(this.ink[i], Math.round(255 * Math.min(1, (FINGER_R + SOFT - distance) / (SOFT * 2)))); });
    } else {
      stamp(INK_W, INK_H, 1 / INK_RES, CLOTH_R, (i) => { this.ink[i] = 0; });
      stamp(FILM_W, FILM_H, CELL_SIZE, CLOTH_R, (i) => { this.film[i] = 0; });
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

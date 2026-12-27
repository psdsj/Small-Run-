// 总控室里要用到的平面图案：码表、地图、图形按钮、数量点。都不含文字：顺序用骰子似的点数表示。
import * as THREE from 'three';
import { AREA, HATCHES, MAP, PLAN, puzzleRoom, STATIONS, TURNSTILE } from '../../../../shared/levels/maze/layout.ts';
import { CODES } from '../../../../shared/levels/maze/morse.ts';
import { inZone } from '../../../../shared/levels/level.ts';
import { SYMBOLS } from '../../../../shared/levels/fog-glass/symbols.ts';
import { symbolTexture } from '../fog-glass/symbol-art.ts';

const PAPER = '#f4efe6', INK = '#26303a', ORANGE = '#e4572e';
type Context = CanvasRenderingContext2D;

function board(w: number, h: number) {
  const c = document.createElement('canvas'), g = c.getContext('2d')!, map = new THREE.CanvasTexture(c);
  c.width = w; c.height = h;
  map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
  return { g, map };
}

/** 骰子点数的排法，坐标 -1–1 */
const PIPS: [number, number][][] = [[[0, 0]], [[-1, -1], [1, 1]], [[-1, -1], [0, 0], [1, 1]], [[-1, -1], [1, -1], [-1, 1], [1, 1]], [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]]];
function pips(g: Context, n: number, x: number, y: number, spread: number, r: number) {
  for (const [dx, dy] of PIPS[n]) { g.beginPath(); g.arc(x + dx * spread, y + dy * spread, r, 0, 7); g.fill(); }
}
/** 第 n 个槽前面的点数，n 从 0 开始 */
export function pipTexture(n: number) {
  const { g, map } = board(128, 128);
  g.fillStyle = PAPER; g.fillRect(0, 0, 128, 128);
  g.fillStyle = INK; pips(g, n, 64, 64, 32, 13);
  return map;
}

/** 4 种图形：圆、三角、方、十字。i 为 null 时只有底色 */
export function glyphTexture(i: number | null) {
  const { g, map } = board(128, 128);
  g.fillStyle = INK; g.fillRect(0, 0, 128, 128);
  g.fillStyle = '#ffd36b'; g.beginPath();
  if (i === 0) g.arc(64, 64, 40, 0, 7);
  if (i === 1) { g.moveTo(64, 20); g.lineTo(108, 100); g.lineTo(20, 100); }
  if (i === 2) g.rect(28, 28, 72, 72);
  if (i === 3) { g.rect(51, 20, 26, 88); g.rect(20, 51, 88, 26); }
  g.fill();
  return map;
}

/** 码表：3 × 3 格，每格上面是图案、下面是点划 */
export class Chart {
  private board = board(1024, 768);
  readonly map = this.board.map;
  private symbols = SYMBOLS.map((_, i) => symbolTexture(i, INK, PAPER).image as HTMLCanvasElement);
  constructor() { this.draw(null); }

  draw(chart: number[] | null) {
    const { g } = this.board, w = 1024 / 3, h = 256;
    g.fillStyle = PAPER; g.fillRect(0, 0, 1024, 768);
    g.strokeStyle = '#cfc6b4'; g.lineWidth = 4;
    for (const k of [1, 2]) { g.beginPath(); g.moveTo(w * k, 20); g.lineTo(w * k, 748); g.moveTo(20, h * k); g.lineTo(1004, h * k); g.stroke(); }
    chart?.forEach((code, symbol) => {
      const x = (symbol % 3) * w, y = Math.floor(symbol / 3) * h, unit = 13;
      g.drawImage(this.symbols[symbol], x + w / 2 - 80, y + 14, 160, 160);
      const long = (dash: 0 | 1) => (dash ? 3.4 : 1.2) * unit, total = CODES[code].reduce<number>((n, d) => n + long(d) + unit * 1.6, -unit * 1.6);
      let at = x + (w - total) / 2;
      g.fillStyle = ORANGE;
      for (const dash of CODES[code]) { g.beginPath(); g.roundRect(at, y + 194, long(dash), unit * 1.7, unit * 0.6); g.fill(); at += long(dash) + unit * 1.6; }
    });
    this.map.needsUpdate = true;
  }
}

interface Spot { x: number; y: number; z: number }
/** 地图：墙、升降门、摩斯机（点数是它的顺序）和人。不画高低差、断口、铆钉，也不画人面朝哪边，要靠迷宫里的人说 */
export class MazeMap {
  private static W = 1024;
  private board = board(MazeMap.W, Math.round(MazeMap.W * MAP.h / MAP.w));
  readonly map = this.board.map;

  /** open：升降门开着没有，为 null 时不画门。gm：给测试用的小地图，自己画成蓝色，没在解谜时也标出摩斯机（不带点数） */
  draw(order: number[] | null, open: ((hatch: number) => boolean) | null, players: Iterable<Spot>, gm?: { me: Spot | null }) {
    const { g } = this.board, { width, height } = g.canvas, { x: [x0, x1], z: [z0, z1] } = AREA;
    const k = Math.min(width / (x1 - x0 + 1.4), height / (z1 - z0 + 1.4)), px = (x: number) => width / 2 + (x - (x0 + x1) / 2) * k, pz = (z: number) => height / 2 + (z - (z0 + z1) / 2) * k;
    const line = (ax: number, az: number, bx: number, bz: number, color: string, w: number) => { g.strokeStyle = color; g.lineWidth = w; g.beginPath(); g.moveTo(px(ax), pz(az)); g.lineTo(px(bx), pz(bz)); g.stroke(); };
    g.fillStyle = '#16323a'; g.fillRect(0, 0, width, height);
    g.fillStyle = '#8fd6cf';
    for (const s of PLAN) g.fillRect(px(s.x0) - 0.5, pz(s.z0) - 0.5, (s.x1 - s.x0) * k + 1, (s.z1 - s.z0) * k + 1);
    line(TURNSTILE.x - TURNSTILE.hx, TURNSTILE.z, TURNSTILE.x + TURNSTILE.hx, TURNSTILE.z, '#f2c14e', 6);
    g.lineCap = 'butt';
    if (open) HATCHES.forEach((h, i) => { g.setLineDash(open(i) ? [6, 16] : []); line(h.x, h.z - h.hz, h.x, h.z + h.hz, open(i) ? '#7dff9a' : ORANGE, 12); });
    g.setLineDash([]);
    if (order || gm) STATIONS.forEach((s, i) => {
      const x = px(s.x + s.nx * 0.33), y = pz(s.z + s.nz * 0.33);
      g.fillStyle = '#f2c14e'; g.beginPath(); g.roundRect(x - 24, y - 24, 48, 48, 9); g.fill();
      if (order) { g.fillStyle = INK; pips(g, order[i], x, y, 13, 5.5); }
    });
    for (const p of players) {
      if (!inZone(puzzleRoom.rooms[1], p.x, p.y + 0.1, p.z)) continue;
      g.fillStyle = '#ffffff'; g.beginPath(); g.arc(px(p.x), pz(p.z), 12, 0, 7); g.fill();
      g.fillStyle = gm && p === gm.me ? '#4ea5d9' : ORANGE; g.beginPath(); g.arc(px(p.x), pz(p.z), 8.5, 0, 7); g.fill();
    }
    this.map.needsUpdate = true;
  }
}

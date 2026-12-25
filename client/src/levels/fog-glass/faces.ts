// 结果显示器上的表情。用线条画，不用字体，各台电脑上看到的都一样。坐标：x 0–1.5，y 0–1，y 向下。
import * as THREE from 'three';
import { trace } from '../../../../shared/levels/fog-glass/symbols.ts';

type Point = [number, number];
/** lines：各笔，连成平滑曲线，重复的点是折角；dots：实心圆 [x, y, 半径]；blush：有没有腮红 */
export interface Face { lines: Point[][]; dots: [number, number, number][]; blush: boolean }

const L = 0.45, R = 1.05, EYE = 0.4; // 左右眼的 x，眼睛的 y
const corner = (...points: Point[]): Point[] => points.flatMap((p) => [p, p]);
const ring = (x: number, y: number, r: number): Point[] => Array.from({ length: 13 }, (_, i) => [x + r * Math.cos(i * Math.PI / 6), y + r * Math.sin(i * Math.PI / 6)]);
const smile: Point[] = [[0.62, 0.62], [0.68, 0.7], [0.75, 0.73], [0.82, 0.7], [0.88, 0.62]];
/** 小猫嘴：w */
const cat: Point[][] = [[[0.57, 0.62], [0.6, 0.7], [0.66, 0.73], [0.72, 0.7], [0.75, 0.62]], [[0.75, 0.62], [0.78, 0.7], [0.84, 0.73], [0.9, 0.7], [0.93, 0.62]]];
const arch = (x: number): Point[] => [[x - 0.12, EYE + 0.05], [x - 0.07, EYE - 0.05], [x, EYE - 0.09], [x + 0.07, EYE - 0.05], [x + 0.12, EYE + 0.05]];

/** 出结果前依次弹出的 4 个 */
export const WAITING: Face[] = [
  { lines: cat, dots: [[L, EYE, 0.07], [R, EYE, 0.07]], blush: true },
  { lines: [arch(L), arch(R), smile], dots: [], blush: true },
  { lines: [ring(L, EYE, 0.13), ring(R, EYE, 0.13), ring(0.75, 0.7, 0.05)], dots: [[L + 0.03, EYE - 0.02, 0.05], [R + 0.03, EYE - 0.02, 0.05]], blush: false },
  { lines: [arch(R), smile], dots: [[L, EYE, 0.07]], blush: true },
];
/** >w< */
export const RIGHT: Face = {
  lines: [corner([L - 0.12, EYE - 0.12], [L + 0.1, EYE], [L - 0.12, EYE + 0.12]), corner([R + 0.12, EYE - 0.12], [R - 0.1, EYE], [R + 0.12, EYE + 0.12]), ...cat], dots: [], blush: true,
};
/** T_T */
export const WRONG: Face = {
  lines: [corner([L - 0.14, EYE - 0.12], [L + 0.14, EYE - 0.12]), corner([L, EYE - 0.12], [L, EYE + 0.2]), corner([R - 0.14, EYE - 0.12], [R + 0.14, EYE - 0.12]), corner([R, EYE - 0.12], [R, EYE + 0.2]), corner([0.62, 0.72], [0.88, 0.72])], dots: [], blush: false,
};

/** 透明底，长宽比 1.5 */
export function faceTexture({ lines, dots, blush }: Face) {
  const S = 256, c = document.createElement('canvas'), g = c.getContext('2d')!;
  c.width = S * 1.5; c.height = S;
  const dot = (x: number, y: number, r: number, color: string) => { g.fillStyle = color; g.beginPath(); g.arc(x * S, y * S, r * S, 0, 7); g.fill(); };
  if (blush) for (const x of [0.26, 1.24]) dot(x, 0.6, 0.07, '#ff8fa3');
  g.strokeStyle = '#ffffff'; g.lineWidth = 0.064 * S; g.lineCap = g.lineJoin = 'round';
  for (const line of lines) {
    g.beginPath();
    for (const [x, y] of trace(line)) g.lineTo(x * S, y * S);
    g.stroke();
  }
  for (const [x, y, r] of dots) dot(x, y, r, '#ffffff');
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
  return map;
}

// 把图案画成粗细不匀的手绘笔触，屏幕和图案牌共用。
import * as THREE from 'three';
import { SYMBOLS, trace } from '../../../../shared/levels/fog-glass/symbols.ts';

const SIZE = 256, PAD = 0.1;

/** symbol 为 null 时只有底色 */
export function symbolTexture(symbol: number | null, ink: string, paper: string) {
  const c = document.createElement('canvas'), g = c.getContext('2d')!;
  c.width = c.height = SIZE;
  g.fillStyle = paper; g.fillRect(0, 0, SIZE, SIZE);
  g.fillStyle = ink;
  const at = (v: number) => SIZE * (PAD + (1 - PAD * 2) * v);
  for (const stroke of symbol === null ? [] : SYMBOLS[symbol]) {
    const points = trace(stroke, 24);
    let run = symbol! * 1.7; // 每种图案的粗细变化从不同的相位开始
    points.forEach(([x, y], i) => {
      const [px, py] = points[Math.max(0, i - 1)], n = Math.max(1, Math.ceil(Math.hypot(x - px, y - py) * SIZE / 2));
      for (let k = 1; k <= n; k++) {
        run += Math.hypot(x - px, y - py) / n;
        g.beginPath(); g.arc(at(px + (x - px) * k / n), at(py + (y - py) * k / n), SIZE * 0.034 * (1 + 0.2 * Math.sin(run * 9)), 0, 7); g.fill();
      }
    });
  }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
  return map;
}

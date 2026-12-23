// 第一关的调参面板（F4，仅开发模式）。改动发给服务器，由服务器通知房间里所有人。
import { defaultConfig, GLASS_KEYS, type GlassConfig, type GlassKey, PARAMS } from '../../../../shared/levels/fog-glass/config.ts';

/** 当前房间正在使用的参数，由服务器下发 */
export const tuning: GlassConfig = defaultConfig();

export class TuningPanel {
  private inputs = new Map<GlassKey, HTMLInputElement[]>();
  private root: HTMLElement; private status: HTMLElement;

  constructor(root: HTMLElement, change: (key: GlassKey, value: number) => void) {
    this.root = root;
    const title = document.createElement('b'), buttons = document.createElement('div');
    this.status = document.createElement('pre');
    title.textContent = '第一关参数 · F4 关闭 · 点画面继续走动';
    root.append(title, this.status);
    for (const key of GLASS_KEYS) {
      const { min, max, step, label } = PARAMS[key], row = document.createElement('label'), line = document.createElement('div');
      const pair = ['range', 'number'].map((type) => {
        const input = document.createElement('input');
        Object.assign(input, { type, min: String(min), max: String(max), step: String(step), ariaLabel: label });
        input.dataset.key = key;
        input.addEventListener(type === 'range' ? 'input' : 'change', () => { if (input.value) change(key, Number(input.value)); });
        input.addEventListener('keydown', (e) => { if (e.code !== 'F4') e.stopPropagation(); });
        return input;
      });
      line.append(...pair); row.append(label, line); root.append(row);
      this.inputs.set(key, pair);
    }
    const button = (text: string, click: (b: HTMLButtonElement) => void) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = text; b.onclick = () => click(b); buttons.append(b); };
    button('恢复默认', () => { for (const k of GLASS_KEYS) change(k, PARAMS[k].value); });
    button('复制当前值', async (b) => {
      const text = GLASS_KEYS.map((k) => `${k}: ${tuning[k]}`).join('\n');
      try { await navigator.clipboard.writeText(text); b.textContent = '已复制'; } catch { prompt('当前参数：', text); }
      setTimeout(() => { b.textContent = '复制当前值'; }, 1500);
    });
    root.append(buttons);
    this.receive(tuning);
  }

  receive(config: GlassConfig) {
    Object.assign(tuning, config);
    for (const [key, pair] of this.inputs) for (const input of pair) if (input !== document.activeElement || input.type === 'range') input.value = String(tuning[key]);
  }

  show(text: string) { if (!this.root.hidden) this.status.textContent = text; }
}

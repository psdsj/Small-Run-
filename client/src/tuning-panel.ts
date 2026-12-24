// 调参面板（仅 DEV_TOOLS）：每个参数一条滑块加一个数字框。改动交给 change，由使用者决定存在哪里。
export interface TuningParam { min: number; max: number; step: number; label: string }

interface Options<K extends string> {
  root: HTMLElement; title: string;
  params: Record<K, TuningParam>;
  /** 当前值；面板只读它，refresh() 时更新滑块 */
  values: Record<K, number>;
  change(key: K, value: number): void;
  reset(): void;
  /** 额外的按钮：文字 → 点击 */
  extra?: Record<string, () => void>;
}

export class Panel<K extends string> {
  private inputs = new Map<K, HTMLInputElement[]>();
  private root: HTMLElement; private status: HTMLElement; private values: Record<K, number>;

  constructor({ root, title: heading, params, values, change, reset, extra = {} }: Options<K>) {
    this.root = root; this.values = values;
    const keys = Object.keys(params) as K[];
    const title = document.createElement('b'), buttons = document.createElement('div');
    this.status = document.createElement('pre');
    title.textContent = heading;
    root.append(title, this.status);
    for (const key of keys) {
      const { min, max, step, label } = params[key], row = document.createElement('label'), line = document.createElement('div');
      const pair = ['range', 'number'].map((type) => {
        const input = document.createElement('input');
        Object.assign(input, { type, min: String(min), max: String(max), step: String(step), ariaLabel: label });
        input.dataset.key = key;
        input.addEventListener(type === 'range' ? 'input' : 'change', () => { if (input.value) change(key, Number(input.value)); });
        input.addEventListener('keydown', (e) => { if (e.code !== 'F2' && e.code !== 'F4') e.stopPropagation(); });
        return input;
      });
      line.append(...pair); row.append(label, line); root.append(row);
      this.inputs.set(key, pair);
    }
    const button = (text: string, click: (b: HTMLButtonElement) => void) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = text; b.onclick = () => click(b); buttons.append(b); };
    button('恢复默认', reset);
    button('复制当前值', async (b) => {
      const text = keys.map((k) => `${k}: ${values[k]}`).join('\n');
      try { await navigator.clipboard.writeText(text); b.textContent = '已复制'; } catch { prompt('当前参数：', text); }
      setTimeout(() => { b.textContent = '复制当前值'; }, 1500);
    });
    for (const [text, click] of Object.entries(extra)) button(text, click);
    root.append(buttons);
    this.refresh();
  }

  /** 参数变了，更新各个滑块 */
  refresh() {
    for (const [key, pair] of this.inputs) for (const input of pair) if (input !== document.activeElement || input.type === 'range') input.value = String(this.values[key]);
  }

  show(text: string) { if (!this.root.hidden) this.status.textContent = text; }
}

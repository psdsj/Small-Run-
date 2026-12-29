// 调参面板里的一页（仅 DEV_TOOLS）：每个参数一条滑块加一个数字框。改动交给 change，由使用者决定存在哪里。
// 恢复默认、保存当前配置、复制当前值三个按钮每一页都有。
import { type AllValues, builtIn, PANEL_IDS, type PanelId } from '../../shared/panels.ts';
import type { Params } from '../../shared/tuning.ts';

interface Options<K extends string> {
  /** 在 shared/panels.ts 登记的名字 */
  id: PanelId;
  root: HTMLElement;
  params: Params<K>;
  /** 当前值；改动先写进来，服务器确认后再以它的为准 */
  values: Record<K, number>;
  change(key: K, value: number): void;
  /** 点了恢复默认之后，除了参数还要恢复什么 */
  reset?(): void;
  /** 额外的按钮：文字 → 点击 */
  extra?: Record<string, () => void>;
}

/** 各页现在的默认值：保存过的，没保存过就是代码里的 */
const usual = Object.fromEntries(PANEL_IDS.map((id) => [id, builtIn(id)])) as Record<PanelId, Record<string, number>>;
export const setUsual = (all: AllValues) => { Object.assign(usual, all); };

let send: (id: PanelId, values: Record<string, number>) => void = () => {};
export const onSave = (fn: typeof send) => { send = fn; };
const waiting = new Map<PanelId, (ok: boolean) => void>();
/** 服务器回复了保存的结果 */
export const saved = (id: PanelId, ok: boolean) => waiting.get(id)?.(ok);

export class Panel<K extends string> {
  private inputs = new Map<K, HTMLInputElement[]>();
  private root: HTMLElement; private status: HTMLElement; private values: Record<K, number>;

  constructor({ id, root, params, values, change, reset, extra = {} }: Options<K>) {
    this.root = root; this.values = values;
    const keys = Object.keys(params) as K[];
    const buttons = document.createElement('div');
    /** 立即写进 values：打完数字直接点保存时，服务器的确认还没回来 */
    const set = (key: K, value: number) => {
      if (!Number.isFinite(value)) return;
      values[key] = Math.max(params[key].min, Math.min(params[key].max, value));
      change(key, values[key]);
      this.refresh();
    };
    this.status = document.createElement('pre');
    root.append(this.status);
    for (const key of keys) {
      const { min, max, step, label } = params[key], row = document.createElement('label'), line = document.createElement('div');
      const pair = ['range', 'number'].map((type) => {
        const input = document.createElement('input');
        Object.assign(input, { type, min: String(min), max: String(max), step: String(step), ariaLabel: label });
        input.dataset.key = key;
        input.addEventListener(type === 'range' ? 'input' : 'change', () => { if (input.value) set(key, Number(input.value)); });
        input.addEventListener('keydown', (e) => { if (e.code !== 'F2') e.stopPropagation(); });
        return input;
      });
      line.append(...pair); row.append(label, line); root.append(row);
      this.inputs.set(key, pair);
    }
    const button = (text: string, click: (b: HTMLButtonElement) => void) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = text; b.onclick = () => click(b); buttons.append(b); };
    button('恢复默认', () => { for (const k of keys) if (Object.hasOwn(usual[id], k)) set(k, usual[id][k]); reset?.(); });
    button('保存当前配置', (b) => {
      const done = (text: string) => {
        clearTimeout(timer); waiting.delete(id); b.textContent = text;
        setTimeout(() => { b.textContent = '保存当前配置'; b.disabled = false; }, 1500);
      };
      const timer = setTimeout(() => done('没有保存成功'), 3000); // 断线了，或服务器不接受
      b.disabled = true; b.textContent = '保存中…';
      waiting.set(id, (ok) => done(ok ? '已保存' : '没有保存成功'));
      send(id, { ...values });
    });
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

// 参数面板“保存当前配置”的存取。保存的值写进 tuning.json，盖过代码里的默认值，新建的房间和重启后都用它。
// 不改写 config.ts：npm run dev 会因此重启，把正在玩的人都断开。这个文件由程序读取而不是 import，改动不触发重启。
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { type AllValues, builtIn, PANEL_IDS, type PanelId, PANELS, type PanelValues } from '../shared/panels.ts';
import { setIn } from '../shared/tuning.ts';

type Saved = Record<string, unknown>;
const isObject = (v: unknown): v is Saved => typeof v === 'object' && v !== null && !Array.isArray(v);

export class Tuning {
  private file: string | null;
  private memory: Saved = {};

  /** file 省略则只存在内存里，测试用：不受本机保存过的值影响，也不会改动它 */
  constructor(file: string | null = null) { this.file = file; }

  private read(): Saved {
    if (!this.file) return this.memory;
    let text: string;
    try { text = readFileSync(this.file, 'utf8'); } catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return {}; throw e; }
    const data: unknown = JSON.parse(text);
    if (!isObject(data)) throw new Error('内容应为一个对象');
    return data;
  }

  /** 某个面板现在的默认值：保存过的盖过代码里的 */
  load<P extends PanelId>(id: P): PanelValues<P> {
    const values = builtIn(id);
    try {
      const saved = this.read()[id];
      if (isObject(saved)) for (const [k, v] of Object.entries(saved)) setIn<string>(PANELS[id], values, k, v);
    } catch (e) { console.error(`读不了保存的参数 ${this.file}（${(e as Error).message}），改用代码里的默认值`); }
    return values;
  }

  all() { return Object.fromEntries(PANEL_IDS.map((id) => [id, this.load(id)])) as AllValues; }

  /** 保存一个面板的值，来自网络，不认识的键丢掉、超出范围的夹住。只写与代码默认值不同的。文件坏了或写不进去返回 false，不覆盖原来的内容 */
  save(id: PanelId, values: unknown) {
    if (!isObject(values)) return false;
    try {
      const data = this.read(), basic: Record<string, number> = builtIn(id), next: Record<string, number> = this.load(id);
      for (const k of Object.keys(basic)) if (Object.hasOwn(values, k)) setIn<string>(PANELS[id], next, k, values[k]);
      const changed = Object.fromEntries(Object.entries(next).filter(([k, v]) => v !== basic[k]));
      if (Object.keys(changed).length) data[id] = changed; else delete data[id];
      if (this.file) {
        writeFileSync(`${this.file}.tmp`, `${JSON.stringify(data, null, 2)}\n`);
        renameSync(`${this.file}.tmp`, this.file); // 先写完再替换，中途出错不会留下半个文件
      }
      return true;
    } catch (e) { console.error(`参数没有保存到 ${this.file}：${(e as Error).message}`); return false; }
  }
}

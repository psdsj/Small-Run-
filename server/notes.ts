// 大地图图钉的存取（仅 DEV_TOOLS）。和 tuning.ts 一样由程序读写而不是 import，改动不会让 npm run dev 重启。
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { MAX_NOTES, type Note, parseNote } from '../shared/notes.ts';

export class Notes {
  private file: string | null;
  private memory: Note[] = [];

  /** file 省略则只存在内存里，测试用 */
  constructor(file: string | null = null) { this.file = file; }

  /** 每次现读：文件可能刚被人或 AI 改过（删掉做完的图钉） */
  list(): Note[] {
    if (!this.file) return this.memory;
    let text: string;
    try { text = readFileSync(this.file, 'utf8'); } catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return []; throw e; }
    const data: unknown = JSON.parse(text);
    if (!Array.isArray(data)) throw new Error('内容应为一个数组');
    const seen = new Set<number>();
    return data.flatMap((v) => { const n = parseNote(v); if (!n || !n.id || seen.has(n.id)) return []; seen.add(n.id); return [n]; });
  }

  /**
   * 新增（id 为 0，编号由这里给）、修改（id 已有）或删除（note 为 null）一个图钉。内容来自网络。
   * 文件坏了或写不进去返回 false，不覆盖原来的内容。
   */
  apply(id: unknown, note: unknown) {
    try {
      let notes = this.list();
      const top = Math.max(0, ...notes.map((n) => n.id));
      if (note === null) { if (!notes.some((n) => n.id === id)) return false; notes = notes.filter((n) => n.id !== id); }
      else {
        const next = parseNote(note);
        if (!next || next.id !== id) return false;
        if (next.level) notes = notes.filter((n) => n.level !== next.level || n.id === id); // 一关只能摆在一个地方
        const at = notes.findIndex((n) => n.id === id);
        if (at >= 0) notes[at] = next;
        else if (id !== 0 || notes.length >= MAX_NOTES) return false;
        else notes.push({ ...next, id: top + 1 });
      }
      if (this.file) {
        // 一行一个，方便人看和改
        writeFileSync(`${this.file}.tmp`, notes.length ? `[\n${notes.map((n) => `  ${JSON.stringify(n)}`).join(',\n')}\n]\n` : '[]\n');
        renameSync(`${this.file}.tmp`, this.file);
      } else this.memory = notes;
      return true;
    } catch (e) { console.error(`图钉没有保存到 ${this.file}：${(e as Error).message}`); return false; }
  }

  /** 读不了就当没有，不让人进不了房间 */
  safeList(): Note[] {
    try { return this.list(); } catch (e) { console.error(`读不了图钉 ${this.file}：${(e as Error).message}`); return []; }
  }
}

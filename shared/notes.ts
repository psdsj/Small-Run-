// 大地图上的图钉（仅 DEV_TOOLS）：在俯视地图上标一个位置、写一句想在这里改什么。
// 图钉也可以带着一个关卡：表示想把这一关按原大小搬到这里，地图上画出它的轮廓。只是示意，关卡真正的位置不变。
// 存在 docs/world-notes.json，给改代码的人和 AI 照着做；做完的删掉。游戏本身不读它。
import { LEVEL_IDS, type LevelId } from './levels/sites.ts';
import { environments } from './world/terrain.ts';

/** x、z 相对所在环境的中心，和各环境自己的坐标一致；搬动环境不用改图钉 */
export interface Note {
  id: number; env: string; x: number; z: number; text: string;
  /** 想搬到这里的关卡：(x, z) 是它的场地原点，也就是正门那面墙的中点。每关最多一个；带关卡的图钉可以不写字 */
  level?: LevelId;
  /** 从上往下看顺时针转了多少度，0–359 的整数：正门朝北、东、南、西依次是 0、90、180、270。只和 level 一起出现 */
  angle?: number;
}

export const MAX_NOTES = 300;
export const MAX_NOTE_TEXT = 200;
/** 图钉最远能插到离环境中心多远：比能走的范围大，远景也能标 */
export const NOTE_REACH = 400;

/** 校验来自网络或文件的图钉；不合法返回 null。id 原样带回，由调用方决定用不用 */
export function parseNote(v: unknown): Note | null {
  if (typeof v !== 'object' || v === null) return null;
  const { id, env, x, z, text, level, angle = 0 } = v as Record<string, unknown>, placed = level !== undefined;
  if (placed && (!LEVEL_IDS.includes(level as LevelId) || typeof angle !== 'number' || !Number.isFinite(angle))) return null;
  if (!Number.isInteger(id) || (id as number) < 0 || !environments.some((e) => e.id === env)) return null;
  if (typeof x !== 'number' || typeof z !== 'number' || !Number.isFinite(x) || !Number.isFinite(z) || typeof text !== 'string') return null;
  const clamp = (n: number) => Math.round(Math.max(-NOTE_REACH, Math.min(NOTE_REACH, n)) * 10) / 10;
  const clean = [...text.replace(/\p{C}/gu, ' ').trim()].slice(0, MAX_NOTE_TEXT).join('');
  if (!clean && !placed) return null;
  return { id: id as number, env: env as string, x: clamp(x), z: clamp(z), text: clean, ...(placed && { level: level as LevelId, angle: ((Math.round(angle as number) % 360) + 360) % 360 }) };
}

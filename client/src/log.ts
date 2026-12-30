// 运行时日志：log、logWarning、logError 三档。都会照常输出到浏览器控制台；DEV_TOOLS 打开时另存一份，给日志面板（log-panel.ts）显示。
import { DEV_TOOLS } from '../../shared/flags.ts';

export type LogLevel = 'log' | 'warning' | 'error';
/** count：连续重复了几次 */
export interface LogEntry { level: LogLevel; time: Date; text: string; count: number }

export const MAX_ENTRIES = 500;
const MAX_TEXT = 4000;
export const entries: LogEntry[] = [];
// 先存下原来的函数：captureLogs 会替换 console 上的，不存就会记两遍
const raw = { log: console.log.bind(console), warning: console.warn.bind(console), error: console.error.bind(console) };
let changed: (entry: LogEntry, added: boolean) => void = () => {};

function describe(value: unknown) {
  if (typeof value === 'string') return value;
  if (value instanceof Error) return value.stack || String(value);
  try { return JSON.stringify(value) ?? String(value); } catch { return String(value); } // 循环引用等转不了的
}

function record(level: LogLevel, args: unknown[]) {
  if (!DEV_TOOLS) return;
  const text = args.map(describe).join(' ').slice(0, MAX_TEXT), last = entries.at(-1);
  // 主循环里的错误每帧都会来一次，合并成一条，不然会把前面的日志全挤掉
  if (last?.level === level && last.text === text) { last.count++; last.time = new Date(); changed(last, false); return; }
  const entry = { level, time: new Date(), text, count: 1 };
  entries.push(entry);
  if (entries.length > MAX_ENTRIES) entries.shift();
  changed(entry, true);
}

function write(level: LogLevel, args: unknown[]) { raw[level](...args); record(level, args); }
export const log = (...args: unknown[]) => write('log', args);
export const logWarning = (...args: unknown[]) => write('warning', args);
export const logError = (...args: unknown[]) => write('error', args);

/** 有新日志（added），或最后一条又重复了一次时调用 */
export function onLog(listener: typeof changed) { changed = listener; }

/** 把 Three.js 等直接写到控制台的内容、没有捕获的异常也记下来 */
export function captureLogs() {
  console.log = console.info = log;
  console.warn = logWarning;
  console.error = logError;
  // 这两种浏览器自己会输出到控制台，只需要记录
  addEventListener('error', (e) => record('error', [e.error ?? `${e.message} ${e.filename}:${e.lineno}`]));
  addEventListener('unhandledrejection', (e) => record('error', ['未处理的 Promise 异常', e.reason]));
}

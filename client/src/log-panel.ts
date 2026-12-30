// 日志按钮和日志面板（仅 DEV_TOOLS）。挂在 body 上、排在大厅和菜单后面，所以在哪个界面都点得到；走动时按住左 Alt 呼出光标来点。
import { captureLogs, entries, type LogEntry, type LogLevel, MAX_ENTRIES, onLog } from './log.ts';

const LEVELS: [LogLevel, string][] = [['log', '日志'], ['warning', '警告'], ['error', '错误']];

export function createLogPanel() {
  const toggle = document.createElement('button'), panel = document.createElement('div'), bar = document.createElement('div'), list = document.createElement('ol'), clear = document.createElement('button');
  toggle.id = 'log-toggle'; toggle.type = 'button'; toggle.textContent = '日志';
  panel.id = 'log-panel'; panel.hidden = true; bar.className = 'bar';
  toggle.setAttribute('aria-controls', panel.id); toggle.ariaExpanded = 'false';

  // 每档一个开关，点一下隐藏或显示这一档
  for (const [level, name] of LEVELS) {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = name; b.dataset.level = level; b.ariaPressed = 'true';
    b.onclick = () => { b.ariaPressed = String(!list.classList.toggle(`no-${level}`)); };
    bar.append(b);
  }
  clear.type = 'button'; clear.className = 'clear'; clear.textContent = '清空日志';
  clear.onclick = () => { entries.length = 0; list.replaceChildren(); };
  bar.append(clear);
  panel.append(bar, list);

  const toBottom = () => { list.scrollTop = list.scrollHeight; };
  function fill(row: Element, { time, text, count }: LogEntry) {
    row.textContent = `${time.toTimeString().slice(0, 8)}  ${text}${count > 1 ? `  ×${count}` : ''}`;
  }
  function show(entry: LogEntry, added: boolean) {
    // 停在最底下时才跟着滚，往回翻看时不打断
    const follow = !panel.hidden && list.scrollHeight - list.scrollTop - list.clientHeight < 8;
    if (added || !list.lastElementChild) {
      const row = document.createElement('li');
      row.dataset.level = entry.level;
      list.append(row);
      if (list.childElementCount > MAX_ENTRIES) list.firstElementChild!.remove();
    }
    fill(list.lastElementChild!, entry);
    if (follow) toBottom();
  }
  toggle.onclick = () => {
    panel.hidden = !panel.hidden;
    toggle.ariaExpanded = String(!panel.hidden);
    if (!panel.hidden) toBottom();
  };

  for (const entry of entries) show(entry, true);
  onLog(show);
  captureLogs();
  document.body.append(panel, toggle);
}

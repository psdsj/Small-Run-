// 键位表：动作对应哪些键。键盘用 KeyboardEvent.code，鼠标键记作 Mouse0–Mouse4。
export const ACTIONS = {
  forward: { name: '向前', keys: ['KeyW'] },
  back: { name: '向后', keys: ['KeyS'] },
  left: { name: '向左', keys: ['KeyA'] },
  right: { name: '向右', keys: ['KeyD'] },
  run: { name: '奔跑', keys: ['ShiftLeft'] },
  jump: { name: '跳跃', keys: ['Space'] },
  crouch: { name: '蹲下', keys: ['ControlLeft', 'KeyC'] },
  sit: { name: '坐下', keys: ['KeyZ'] },
  raiseL: { name: '举左手', keys: ['KeyQ'] },
  raiseR: { name: '举右手', keys: ['KeyE'] },
  use: { name: '抓取、使用 · 伸左手', keys: ['Mouse0'] },
  drop: { name: '放下、踢、投 · 伸右手', keys: ['Mouse2'] },
  view: { name: '第三人称', keys: ['KeyT'] },
  orbit: { name: '环绕预览人物动作', keys: ['KeyR'] },
  mute: { name: '麦克风开关', keys: ['KeyV'] },
  chat: { name: '文字聊天', keys: ['Enter'] },
  photo: { name: '截图', keys: ['KeyP'] },
} satisfies Record<string, { name: string; keys: string[] }>;

export type Action = keyof typeof ACTIONS;
export type Bindings = Record<Action, string[]>;
export const ACTION_IDS = Object.keys(ACTIONS) as Action[];

export const defaultBindings = () => Object.fromEntries(ACTION_IDS.map((a) => [a, [...ACTIONS[a].keys]])) as Bindings;

/** Esc 要留给菜单，Tab、Alt、Win 用来切换窗口，F1–F12 归浏览器和测试功能 */
export const bindable = (code: string) => /^Mouse[0-4]$/.test(code)
  || /^[A-Z]\w*$/.test(code) && !/^(Escape|Tab|Alt.*|Meta.*|F\d+|Unidentified|Mouse.*)$/.test(code);

/** 把某个动作的第 slot 个键换成 code。这个键已有用途时两边对调，保证每个动作都有键可按。 */
export function rebind(from: Bindings, action: Action, slot: number, code: string): Bindings {
  const old = from[action][slot];
  const next = Object.fromEntries(ACTION_IDS.map((a) => [a, from[a].map((k) => (k === code ? old : k))])) as Bindings;
  next[action][slot] = code;
  return next;
}

/** 读取保存的键位；缺的动作用默认键，内容不对或有重复时全部用默认键。 */
export function parseBindings(saved: string | null): Bindings {
  const result = defaultBindings();
  try {
    const data = JSON.parse(saved ?? '{}') as Record<string, unknown>;
    for (const a of ACTION_IDS) {
      const keys = data[a];
      if (Array.isArray(keys) && keys.length === result[a].length && keys.every((k) => typeof k === 'string' && bindable(k))) result[a] = keys;
    }
  } catch { return defaultBindings(); }
  const all = Object.values(result).flat();
  return new Set(all).size === all.length ? result : defaultBindings();
}

const NAMES: Record<string, string> = {
  Mouse0: '鼠标左键', Mouse1: '鼠标中键', Mouse2: '鼠标右键', Mouse3: '鼠标侧键（后）', Mouse4: '鼠标侧键（前）',
  Space: '空格', ShiftLeft: '左 Shift', ShiftRight: '右 Shift', ControlLeft: '左 Ctrl', ControlRight: '右 Ctrl',
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Backquote: '`', Minus: '-', Equal: '=',
  BracketLeft: '[', BracketRight: ']', Backslash: '\\', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/',
  NumpadAdd: '小键盘 +', NumpadSubtract: '小键盘 -', NumpadMultiply: '小键盘 *', NumpadDivide: '小键盘 /', NumpadDecimal: '小键盘 .', NumpadEnter: '小键盘 Enter',
};
export const keyName = (code: string) => NAMES[code] ?? code.replace(/^(Key|Digit)/, '').replace(/^Numpad(?=\d)/, '小键盘 ');

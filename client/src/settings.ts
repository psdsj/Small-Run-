// Esc 菜单里的设置和操作说明两页。设置有灵敏度和键位，存在本机浏览器里。
import { ACTION_IDS, ACTIONS, type Action, bindable, type Bindings, defaultBindings, keyName, parseBindings, rebind } from './player/bindings.ts';
import type { Input } from './player/input.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

export function createSettings(input: Input) {
  const slider = $<HTMLInputElement>('sensitivity');
  const slots: { action: Action; slot: number; button: HTMLButtonElement }[] = [];
  let bindings: Bindings, waiting: (typeof slots)[number] | null = null;

  function setSensitivity(value: number) {
    const min = Number(slider.min), max = Number(slider.max);
    input.sensitivity = value > 0 ? Math.max(min, Math.min(max, value)) : 1;
    slider.value = String(input.sensitivity);
    slider.style.setProperty('--at', String((input.sensitivity - min) / (max - min))); // 涂黄的那一段画到这里
    $('sensitivity-value').textContent = input.sensitivity.toFixed(2);
  }
  function showKeys() {
    for (const s of slots) {
      const text = s === waiting ? '按下新键…' : keyName(bindings[s.action][s.slot]);
      s.button.textContent = text;
      s.button.ariaLabel = `${ACTIONS[s.action].name}：${text}`;
      s.button.classList.toggle('waiting', s === waiting);
    }
    // 菜单里的操作说明跟着键位变
    for (const el of document.querySelectorAll<HTMLElement>('[data-keys]')) {
      el.textContent = el.dataset.keys!.split(' ').map((a) => bindings[a as Action].map(keyName).join(' / ')).join(' ');
    }
  }
  function setBindings(next: Bindings) { bindings = next; input.setBindings(next); showKeys(); }
  function wait(next: typeof waiting) { waiting = next; showKeys(); }
  function choose(code: string) {
    if (!waiting || !bindable(code)) return; // 不能用的键：继续等
    const { action, slot } = waiting;
    waiting = null;
    setBindings(rebind(bindings, action, slot, code));
    localStorage.setItem('keys', JSON.stringify(bindings));
  }

  for (const action of ACTION_IDS) {
    const row = document.createElement('div'), name = document.createElement('span');
    name.textContent = ACTIONS[action].name;
    row.append(name);
    ACTIONS[action].keys.forEach((_, slot) => {
      const button = document.createElement('button'), s = { action, slot, button };
      button.type = 'button'; button.dataset.action = action;
      // 等待时再点一下同一个按钮，就是选鼠标左键
      button.onclick = () => { if (waiting === s) choose('Mouse0'); else wait(s); };
      slots.push(s); row.append(button);
    });
    $('bindings').append(row);
  }

  // 都用捕获阶段：等待按键时，回车、空格不能再触发按钮
  addEventListener('keydown', (e) => {
    if (e.code === 'Escape' && !$('pause').hidden) closeControls();
    if ($('settings').hidden || $('pause').hidden) return;
    if (!waiting) { if (e.code === 'Escape') close(); return; }
    e.preventDefault(); e.stopImmediatePropagation();
    if (e.repeat) return;
    if (e.code === 'Escape') return wait(null);
    addEventListener('keyup', (up) => up.preventDefault(), { capture: true, once: true }); // Firefox 在松开空格时才触发按钮
    choose(e.code);
  }, { capture: true });
  addEventListener('mousedown', (e) => {
    if (!waiting) return;
    if (e.button) e.preventDefault(); else if (e.target !== waiting.button) wait(null); // 左键点别处是取消
  }, { capture: true });
  addEventListener('mouseup', (e) => {
    if (waiting && e.button) { e.preventDefault(); choose(`Mouse${e.button}`); }
  }, { capture: true });

  function open() { $('menu').hidden = true; $('settings').hidden = false; $('settings-back').focus(); }
  function close() {
    if (waiting) wait(null);
    if ($('settings').hidden) return;
    $('settings').hidden = true; $('menu').hidden = false; $('open-settings').focus();
  }
  // 操作说明也是菜单里的一页
  function closeControls() {
    if ($('controls').hidden) return;
    $('controls').hidden = true; $('menu').hidden = false; $('open-controls').focus();
  }
  $('open-controls').onclick = () => { $('menu').hidden = true; $('controls').hidden = false; $('controls-back').focus(); };
  $('controls-back').onclick = closeControls;
  $('open-settings').onclick = open;
  $('settings-back').onclick = close;
  slider.oninput = () => { setSensitivity(Number(slider.value)); localStorage.setItem('sensitivity', slider.value); };
  $('settings-reset').onclick = () => {
    localStorage.removeItem('sensitivity'); localStorage.removeItem('keys');
    setSensitivity(1); setBindings(defaultBindings());
  };

  setSensitivity(Number(localStorage.getItem('sensitivity')));
  setBindings(parseBindings(localStorage.getItem('keys')));
  return { close: () => { close(); closeControls(); } };
}

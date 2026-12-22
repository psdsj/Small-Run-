// 浏览器快捷键拦截：全屏锁定的键、Ctrl+滚轮、侧键，以及打字时保留编辑组合键。
import assert from 'node:assert/strict';
import { launch } from './harness.ts';

const { open, play, run } = await launch(3969);
await run(async () => {
  const A = await open('阿岩');
  await A.evaluate(`{ window.locks = []; const k = navigator.keyboard, f = k.lock.bind(k); k.lock = (c) => { locks.push(c); return f(c); }; }`);
  await A.click('#create'); await play(A);
  const [fullscreen, locks] = await A.evaluate('[!!document.fullscreenElement, locks]') as [boolean, string[][]];
  assert.ok(fullscreen, '没有进入全屏');
  for (const k of ['KeyW', 'KeyT', 'KeyN', 'Digit1']) assert.ok(locks.at(-1)?.includes(k), `没有锁定 ${k}`);
  assert.ok(!locks.at(-1)!.includes('Escape'));

  /** 派发事件并返回是否被拦下 */
  const blocked = (type: string, init: object, target = 'document.body') => A.evaluate(
    `!${target}.dispatchEvent(new ${type === 'wheel' ? 'WheelEvent' : type.startsWith('key') ? 'KeyboardEvent' : 'MouseEvent'}('${type}', ${JSON.stringify({ bubbles: true, cancelable: true, ...init })}))`);
  assert.ok(await blocked('keydown', { code: 'KeyW', ctrlKey: true }));
  assert.ok(await blocked('wheel', { deltaY: 1, ctrlKey: true }));
  assert.ok(await blocked('mouseup', { button: 3 }));
  assert.ok(await blocked('contextmenu', { button: 2 }));

  await A.keyboard.press('Enter');
  await A.waitForSelector('#chat:not([hidden])');
  const chat = `document.getElementById('chat')`;
  assert.ok(await blocked('keydown', { code: 'KeyW', ctrlKey: true }, chat));
  assert.ok(!await blocked('keydown', { code: 'KeyV', ctrlKey: true }, chat));
  assert.ok(!await blocked('keydown', { code: 'KeyW' }, chat));
});

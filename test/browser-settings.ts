// 设置面板：灵敏度、改键（键盘、鼠标、对调、取消），刷新后保留，恢复默认；截图 settings*。
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import type { Page } from 'puppeteer-core';
import { Btn } from '../shared/player/sim.ts';
import { launch } from './harness.ts';

const { open, play, shot, run } = await launch(3981);
await run(async () => {
  const A = await open('阿岩');
  await A.click('#create'); await play(A);
  const key = (action: string, slot = 0) => `#bindings div:has([data-action="${action}"]) button:nth-of-type(${slot + 1})`;
  const text = (sel: string) => A.$eval(sel, (e) => e.textContent);
  const menu = async (p: Page) => { await p.evaluate('document.exitPointerLock()'); await p.waitForSelector('#menu', { visible: true }); };
  const turn = () => A.evaluate(`(() => { const y = __game.input.yaw; dispatchEvent(new MouseEvent('mousemove', { movementX: 100 })); return y - __game.input.yaw; })()`) as Promise<number>;
  const buttons = () => A.evaluate('__game.input.sample().buttons') as Promise<number>;

  const before = await turn();
  await menu(A);
  assert.equal(await text('[data-keys="forward left back right"]'), 'W A S D');
  await A.click('#open-settings');
  await shot(A, 'settings');
  await A.$eval('#sensitivity', (e) => { (e as HTMLInputElement).value = '2'; e.dispatchEvent(new Event('input')); });

  await A.click(key('jump')); await shot(A, 'settings-waiting');
  await A.keyboard.press('F2'); assert.equal(await text(key('jump')), '按下新键…');
  await A.keyboard.press('KeyF'); assert.equal(await text(key('jump')), 'F');
  await A.click(key('forward')); await A.keyboard.press('Escape'); assert.equal(await text(key('forward')), 'W');
  await A.click(key('forward')); await A.click('#sensitivity-value'); assert.equal(await text(key('forward')), 'W');
  await A.click(key('sit')); await A.keyboard.press('Space'); await sleep(50); assert.equal(await text(key('sit')), '空格');
  await A.click(key('view')); await A.click(key('view'), { button: 'right' });
  assert.deepEqual([await text(key('view')), await text(key('drop'))], ['鼠标右键', 'T']);
  await A.click(key('chat')); await A.click(key('chat'));
  assert.deepEqual([await text(key('chat')), await text(key('use'))], ['鼠标左键', 'Enter']);
  await A.$eval('#settings', (e) => { e.scrollTop = e.scrollHeight; }); await shot(A, 'settings-bottom');
  await A.keyboard.press('Escape');
  await A.waitForSelector('#menu', { visible: true });
  assert.equal(await text('[data-keys="jump"]'), 'F');
  await shot(A, 'settings-menu');

  // 刷新后仍然有效
  A.on('dialog', (d) => void d.accept());
  await A.reload({ waitUntil: 'load' });
  await A.click('#join'); await play(A);
  assert.ok(Math.abs(await turn() / before - 2) < 0.01, '灵敏度没有生效');
  await A.keyboard.down('KeyF'); assert.ok(await buttons() & Btn.Jump); await A.keyboard.up('KeyF');
  await sleep(100);
  await A.keyboard.down('KeyT'); assert.ok(await buttons() & Btn.Drop); await A.keyboard.up('KeyT');
  await A.mouse.click(480, 270); // 聊天改成了左键
  await sleep(100);
  assert.ok(await A.evaluate(`document.activeElement.id === 'chat'`), '左键没有打开聊天');
  await A.keyboard.press('Escape');

  await menu(A);
  await A.click('#open-settings'); await A.click('#settings-reset');
  assert.deepEqual([await text(key('jump')), await text(key('use')), await text('#sensitivity-value')], ['空格', '鼠标左键', '1.00']);
  await A.click(key('jump')); // 等待按键时回到游戏，下次打开应是主菜单
  await A.evaluate('__game.input.lock()'); await A.waitForFunction('__game.input.active');
  await menu(A);
  await A.setViewport({ width: 375, height: 700 }); await A.click('#open-settings'); await shot(A, 'settings-narrow');
  assert.ok(await A.$eval('#settings', (e) => e.scrollWidth <= e.clientWidth), '窄屏横向溢出');
});

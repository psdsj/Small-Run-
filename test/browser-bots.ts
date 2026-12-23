// 模拟玩家：按 B 放入，第三人称查看，再按 B 移走。
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { Btn } from '../shared/player/sim.ts';
import { DEV_TOOLS } from '../shared/flags.ts';
import { launch } from './harness.ts';

if (!DEV_TOOLS) { console.log('main 分支没有模拟玩家，跳过'); process.exit(); }

const { open, play, view, idOf, walkTo, shot, run } = await launch(3971);

await run(async () => {
  const A = await open('阿岩');
  await A.click('#create'); await play(A);
  await A.keyboard.press('b');
  await A.waitForFunction('__game.session.views.size === 11', { timeout: 5000 });
  await A.keyboard.press('t');
  await A.evaluate('__game.input.yaw = 0; __game.input.pitch = -0.12'); await sleep(1500);
  await shot(A, '37-bots');
  const mimic = await idOf(A) + 3; // “学你”是第三个放入的
  await walkTo(A, 0, -6.3); await A.evaluate('__game.input.yaw = 0'); await A.keyboard.down('q'); await sleep(900);
  await A.waitForFunction(`__game.session.views.get(${mimic}).buttons & ${Btn.RaiseL}`, { timeout: 3000 });
  await shot(A, '38-bots-close'); await A.keyboard.up('q');
  await A.evaluate('__game.input.yaw = 1.2'); await sleep(2500); await shot(A, '39-bots-kicker');
  // 走过去看桥边坐着的
  await walkTo(A, 5.5, -3); await walkTo(A, 11, 0); await A.evaluate('__game.input.yaw = -Math.PI / 2; __game.input.pitch = 0.1'); await sleep(500); await shot(A, '40-bots-ledge');
  assert.ok((await view(A, await idOf(A))).x > 10);
  await A.keyboard.press('b');
  await A.waitForFunction('__game.session.views.size === 1', { timeout: 5000 });
});

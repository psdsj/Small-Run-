// 调参面板（F2）的光强一页：固定到夜里，把光强调到 0，画面应变暗；恢复默认后回到原样。
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { DEV_TOOLS } from '../shared/flags.ts';
import { launch } from './harness.ts';

if (!DEV_TOOLS) { console.log('main 分支没有光强面板，跳过'); process.exit(); }
const { open, play, shot, run } = await launch(3991, { env: { TIME_OF_DAY: '0.3' } });
await run(async () => {
  const page = await open('灯光');
  await page.click('#create'); await play(page);
  const lights = () => page.evaluate(`(() => { const o = {}; __game.scene.traverse((l) => { if (l.isLight) o[l.type] = l.intensity; }); return o; })()`) as Promise<Record<string, number>>;
  const set = (key: string, value: number) => page.$eval(`#lights input[type=range][data-key=${key}]`, (e, v) => { (e as HTMLInputElement).value = String(v); e.dispatchEvent(new Event('input')); }, value);
  const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 0.01, `${a} ≠ ${b}`);
  const day = await lights();
  near(day.DirectionalLight, 5.4); near(day.HemisphereLight, 3.3); near(day.PointLight, 5);

  await page.keyboard.press('F2'); await sleep(300);
  assert.ok(await page.$('#lights:not([hidden])'));
  await set('time', 0.8); await sleep(1500);
  const night = await lights();
  near(night.DirectionalLight, 0.1); near(night.HemisphereLight, 0);
  await shot(page, 'lights-night');
  for (const [key, value] of [['moon', 0.2], ['nightAmbient', 0.1], ['nightSky', 0.3], ['roomLamp', 9]] as const) await set(key, value);
  await sleep(500);
  const dim = await lights();
  near(dim.DirectionalLight, 0.2); near(dim.HemisphereLight, 0.1); near(dim.PointLight, 9);
  await shot(page, 'lights-dim');

  await page.mouse.click(650, 300); await sleep(500);
  assert.ok(await page.evaluate('__game.input.active') && await page.$('#lights:not([hidden])'), '点画面应能继续走动，面板留着');
  const tab = (id: string) => page.evaluate(`document.querySelector('#dev-panel [data-page=${id}]').click()`); // 鼠标被游戏锁住了，直接触发点击
  await tab('tuning'); await sleep(200);
  assert.ok(await page.$('#lights[hidden]') && await page.$('#tuning:not([hidden])'), '两页不应同时出现');
  await tab('lights'); await sleep(200);
  await page.evaluate(`[...document.querySelectorAll('#lights button')].find((b) => b.textContent === '恢复默认').click()`); await sleep(300);
  assert.deepEqual(await lights(), day);
  await page.keyboard.press('F2'); await sleep(100); assert.ok(await page.$('#lights[hidden]'));
});

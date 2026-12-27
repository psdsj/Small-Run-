// 端到端：第一关。A、B 各在一间，起雾、写字、对面看到、擦掉；语音不通。
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import type { Page } from 'puppeteer-core';
import { DEV_TOOLS } from '../shared/flags.ts';
import { SITE } from '../shared/levels/fog-glass/layout.ts';
import { launch } from './harness.ts';

const { open, play, idOf, travel, walkTo: walk, shot, run } = await launch(3979);
// 下面的坐标都以 A、B 两间的门在 z = 18.45、玻璃在 x = 0 为准
const X = SITE.x, Z = SITE.z - 18.45, walkTo = (p: Page, x: number, z: number, stop?: number) => walk(p, X + x, Z + z, stop);
const ev = <T>(p: Page, code: string) => p.evaluate(code) as Promise<T>;
const aim = (p: Page, x: number, y: number, z: number) => ev(p, `(() => { const g = __game, v = g.session.views.get(g.session.id), dx = ${X + x} - v.x, dz = ${Z + z} - v.z;
  g.input.yaw = Math.atan2(-dx, -dz); g.input.pitch = Math.atan2(${y} - v.y - 1.35, Math.hypot(dx, dz)); })()`);
const grab = async (p: Page, id: number) => {
  const b = await ev<{ x: number; y: number; z: number }>(p, `(({x,y,z})=>({x,y,z}))(__game.session.props.get(${id}))`);
  await aim(p, b.x - X, b.y, b.z - Z); await sleep(100); await p.mouse.click(400, 300, { delay: 60 }); await sleep(300);
  assert.equal(await ev(p, '__game.session.views.get(__game.session.id).holding'), -id);
};
const putDown = async (p: Page) => { await p.mouse.click(400, 300, { button: 'right', delay: 60 }); await sleep(200); };
const ink = (p: Page) => ev<number>(p, '__game.levels[0].pane.ink.reduce((n, v) => n + (v > 128), 0)');

await run(async () => {
  const A = await open('阿岩');
  await A.click('#create'); await play(A);
  const code = await A.$eval('#room-code', (e) => e.textContent);
  const B = await open('小波', `?room=${code}`);
  await B.click('#join'); await play(B);
  const b = await idOf(B);
  await A.waitForFunction(`__game.voice.stats(${b})?.gain > 0.3`, { timeout: 8000 });

  await travel(A, 'levels'); await travel(B, 'levels');
  await Promise.all([[A, -1], [B, 1]].map(async ([page, s]) => {
    const p = page as Page, side = s as number;
    await walkTo(p, side * 3, 15.5, 0.3);
    if (p === A) { await aim(p, 0, 2.5, 22); await sleep(150); await shot(p, '18-rooms-outside'); }
    if (p === A) { // 从门口拍到门里
      await walkTo(p, side * 3, 17.4, 0.2); await aim(p, -3, 2.3, 19); await sleep(200); await shot(p, '23-door-open');
    }
    await walkTo(p, side * 3, 17.4, 0.2); await walkTo(p, side * 3, 19.8); await walkTo(p, side * 4.7, p === A ? 20.6 : 19.8, 0.2); await sleep(400);
    await grab(p, p === A ? 14 : 16);
    await walkTo(p, side * 0.7, 22, 0.2);
    await aim(p, 0, 2.3, 22);
  }));
  // 关门开始解谜。手里拿着本间的道具，不会被收走
  await walkTo(B, 1.4, 19.3, 0.12); await aim(B, 1.4, 2.5, 18.68); await sleep(200);
  assert.ok(await B.$('#crosshair.target'), '对准门按钮时准星应点亮'); await B.mouse.click(400, 300, { delay: 60 }); await sleep(900);
  assert.equal(await ev(A, '__game.doors.state.isShut(0)'), true); await shot(B, '24-door-shut');
  await walkTo(B, 0.7, 22, 0.15); await aim(B, 0, 2.3, 22);
  const t0 = performance.now();
  await sleep(2200); await shot(A, '19-fogging');
  await A.waitForFunction('__game.levels[0].amount > 0.99', { timeout: 8000 });
  console.log(`就位后 ${((performance.now() - t0) / 1000).toFixed(1)} 秒凝满`);
  assert.ok(await ev<number>(A, `__game.voice.stats(${b}).gain`) < 0.001, '应完全隔音');

  await putDown(A); await putDown(B);
  await walkTo(A, -0.95, 22, 0.15);
  // 写 "R7"：不对称，能看出对面是镜像
  const strokes = [[[21.5, 1.9], [21.5, 2.5], [21.75, 2.4], [21.5, 2.2], [21.78, 1.9]], [[22.05, 2.5], [22.4, 2.5], [22.15, 1.9]]];
  for (const line of strokes) {
    await aim(A, -0.05, line[0][1], line[0][0]); await sleep(60);
    await A.mouse.down(); await sleep(60);
    for (let i = 1; i < line.length; i++) for (let k = 1; k <= 8; k++) {
      const [p, q] = [line[i - 1], line[i]];
      await aim(A, -0.05, p[1] + (q[1] - p[1]) * k / 8, p[0] + (q[0] - p[0]) * k / 8); await sleep(18);
    }
    if (line === strokes[1]) await shot(A, '20-writing');
    await A.mouse.up(); await sleep(60);
  }
  await walkTo(B, 1.4, 22, 0.2); await aim(B, 0, 2.2, 22); await sleep(250);
  await shot(B, '21-mirrored');
  const wrote = await ink(B);
  assert.ok(wrote > 300, `对面只看到 ${wrote} 格`);
  assert.equal(await ink(A), wrote);

  await walkTo(A, -4.6, 23.4, 0.2); await grab(A, 15);
  await walkTo(A, -0.9, 22, 0.2);
  await aim(A, -0.05, 2.45, 21.4); await A.mouse.down();
  for (const y of [2.45, 2.2, 1.95]) for (let z = 21.4; z < 22.55; z += 0.06) { await aim(A, -0.05, y, z); await sleep(18); }
  await shot(A, '22-wiping'); await A.mouse.up(); await sleep(200);
  assert.ok(await ink(B) < wrote * 0.05, `擦完还剩 ${await ink(B)} / ${wrote}`);

  // 谜题：A 抬头看题目，B 按题目从架子上取牌放进槽里
  await walkTo(A, -2, 22, 0.2); await aim(A, -0.2, 3.88, 22); await sleep(200); await shot(A, '26-question');
  await walkTo(B, 3.2, 23.2, 0.2); await aim(B, 3.2, 2, 25.1); await sleep(200); await shot(B, '27-tiles');
  await walkTo(B, 1.7, 20.8, 0.15); await grab(B, 26); await walkTo(B, 3.2, 23.2, 0.2); await aim(B, 3.2, 2, 25.1);
  await B.mouse.down(); await sleep(500); assert.equal(await ev(B, '__game.lens.seeing'), true); await shot(B, '27-lens');
  await B.mouse.up(); await sleep(400); assert.equal(await ev(B, '__game.lens.raised'), false); await putDown(B);
  await A.waitForFunction("__game.levels[0].puzzle.msg.state === 'open'");
  const question = await ev<number[]>(A, '__game.levels[0].puzzle.msg.question');
  for (const [i, symbol] of question.entries()) {
    const x = await ev<number>(B, `__game.session.props.get(${17 + symbol}).x`) - X, z = 22 + (i - 2) * 0.52;
    await walkTo(B, x, 24.4, 0.15); await grab(B, 17 + symbol);
    await walkTo(B, 4.6, 23.2, 0.3); await walkTo(B, 5.2, z, 0.12); await walkTo(B, 5.62, z, 0.12);
    await aim(B, 6.2, 2.05, z); await sleep(200);
    assert.ok(await B.$('#crosshair.target'), '对准槽时准星应点亮'); await B.mouse.click(400, 300, { delay: 60 }); await sleep(300);
  }
  await walkTo(B, 5.62, 22.75, 0.12); await aim(B, 6.42, 2.6, 22.75); await sleep(200);
  assert.ok(await B.$('#crosshair.target'), '对准按钮时准星应点亮'); await B.mouse.click(400, 300, { delay: 60 });
  await walkTo(B, 4.2, 22, 0.2); await aim(B, 6.4, 2.7, 22); await sleep(300); await shot(B, '28-judging');
  await B.waitForFunction("__game.levels[0].puzzle.msg.state !== 'judging'"); await sleep(1800); await shot(B, '28-solved');
  assert.equal(await ev(B, '__game.levels[0].puzzle.msg.state'), 'solved');

  if (!DEV_TOOLS) { // main 分支没有调参面板
    await A.keyboard.press('F2'); await sleep(300);
    assert.equal(await A.$('#tuning'), null);
    return;
  }
  // 调参面板：A 改参数，全房间生效；随后雾停留、消散
  await A.keyboard.press('F2'); await sleep(300);
  await A.click('#dev-panel [data-page=tuning]'); await sleep(100); // 面板默认停在光强那一页
  assert.ok(await A.$('#tuning:not([hidden])'));
  for (const [key, value] of [['holdSeconds', 2], ['fadeSeconds', 3]] as const) {
    await A.$eval(`#tuning input[type=number][data-key=${key}]`, (e, v) => { (e as HTMLInputElement).value = String(v); e.dispatchEvent(new Event('change')); }, value);
  }
  await sleep(300);
  assert.equal(await ev(B, '__game.levels[0].pane.config.holdSeconds'), 2);
  const before = await ev<number>(B, '__game.levels[0].amount');
  await sleep(700); assert.equal(await ev<number>(B, '__game.levels[0].amount'), before, '停留期间不应变淡');
  await sleep(2300); const fading = await ev<number>(B, '__game.levels[0].amount');
  await shot(A, '25-tuning');
  assert.ok(fading > 0.05 && fading < before - 0.1, `应正在消散：${before} → ${fading}`);
  await sleep(2700); assert.equal(await ev<number>(B, '__game.levels[0].amount'), 0);
  await sleep(1000); await A.mouse.click(650, 300); await sleep(500);
  assert.ok(await ev(A, '__game.input.active') && await A.$('#tuning:not([hidden])'), '点画面应能继续走动，面板留着');
  await A.keyboard.press('F2'); await sleep(100); assert.ok(await A.$('#tuning[hidden]'));
});

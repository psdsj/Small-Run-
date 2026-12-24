// 端到端：抓球、抱人、手柄、Ctrl 蹲走。B 有 120ms 延迟。
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import type { Page } from 'puppeteer-core';
import { launch } from './harness.ts';

const { open, play, view, idOf, walkTo, shot, run } = await launch(3975);
const get = <T>(p: Page, expr: string) => p.evaluate(`__game.session.${expr}`) as Promise<T>;
const aim = (p: Page, x: number, y: number, z: number) => p.evaluate(`(() => { const g = __game, v = g.session.views.get(g.session.id), dx = ${x} - v.x, dz = ${z} - v.z;
  g.input.yaw = Math.atan2(-dx, -dz); g.input.pitch = Math.atan2(${y} - v.y - 1.35, Math.hypot(dx, dz)); })()`);

await run(async () => {
  const A = await open('阿岩');
  await A.click('#create'); await play(A);
  const code = await A.$eval('#room-code', (e) => e.textContent);
  const B = await open('小波', `?room=${code}&lag=120`);
  await B.click('#join'); await play(B);
  const a = await idOf(A), b = await idOf(B);

  // Ctrl+W 蹲着前进，页面仍在
  await A.keyboard.down('ControlLeft'); await A.keyboard.down('w'); await sleep(500);
  assert.ok((await view(A, a)).h < 1.2);
  await A.keyboard.up('w'); await A.keyboard.up('ControlLeft');

  // 轻点 Shift 锁定奔跑，停下后解除
  const speed = (p: Page, id: number) => p.evaluate(`new Promise((ok) => { let from; (function f(now) { // 按帧的实际时刻算，机器忙时也准
    const v = __game.session.views.get(${id}); if (!from && now) from = { x: v.x, z: v.z, now };
    from && now - from.now > 300 ? ok(Math.hypot(v.x - from.x, v.z - from.z) / (now - from.now) * 1000) : requestAnimationFrame(f); })(); })`) as Promise<number>;
  // 刚进场是高画质，和别的测试一起跑时只有 10 帧左右，几秒后才自动降档；测速要等帧率稳定
  await A.evaluate(`new Promise((ok, no) => { const t0 = performance.now(); let last = t0, calm = t0; (function f() {
    const now = performance.now(); if (now - last > 34) calm = now; last = now;
    now - calm > 1000 ? ok() : now - t0 > 20000 ? no(new Error('帧率一直不稳')) : requestAnimationFrame(f); })(); })`);
  await A.evaluate('__game.input.yaw = 2.6');
  await A.keyboard.down('w'); await A.keyboard.press('ShiftLeft'); await sleep(300);
  assert.ok(await speed(A, a) > 3, '轻点 Shift 应锁定奔跑');
  await A.keyboard.press('ShiftLeft', { delay: 400 }); await sleep(200);
  assert.ok(await speed(A, a) > 3, '再按、长按后松开都不应取消奔跑');
  await A.keyboard.up('w'); await sleep(100); await A.keyboard.down('w'); await sleep(300);
  assert.ok(await speed(A, a) < 2.4, '停下后应恢复步行');
  await A.keyboard.up('w');

  // B（高延迟）抓球并举起，A 看到的球在 B 头顶
  const ball = await get<{ x: number; y: number; z: number }>(B, 'props.get(4)');
  await walkTo(B, ball.x, ball.z, 0.95); await sleep(300);
  await aim(B, ball.x, ball.y, ball.z); await sleep(100);
  assert.ok(await B.$('#crosshair.target'), '准星应提示可抓');
  await sleep(200); await shot(B, '41-target');
  await B.mouse.click(400, 300, { delay: 60 }); await sleep(400);
  assert.equal(await get(B, `views.get(${b}).holding`), -4);
  await B.evaluate('__game.input.pitch = 0'); await sleep(200);
  await shot(B, '5-hold-ball');
  await B.keyboard.down('e'); await sleep(600);
  const over = await get<{ y: number }>(A, 'props.get(4)'), bv = await view(A, b);
  assert.ok(Math.abs(over.y - bv.y - bv.h - 0.4) < 0.05, '球应在头顶');
  await B.keyboard.up('e'); await B.mouse.click(400, 300, { button: 'right', delay: 60 }); await sleep(500);
  assert.equal(await get(B, `views.get(${b}).holding`), 0);

  // A 抱起 B，边跑边看双方画面里两人的相对位置是否稳定
  const at = await view(A, b);
  await walkTo(A, at.x, at.z, 0.85); await sleep(300);
  const now = await view(A, b);
  await aim(A, now.x, now.y + 0.9, now.z); await sleep(80);
  await A.mouse.click(400, 300, { delay: 60 }); await sleep(600);
  assert.equal(await get(B, `views.get(${b}).held`), a);
  await A.evaluate('__game.input.pitch = 0'); await sleep(200);
  await shot(A, '6-carry-front');
  await A.evaluate('__game.input.yaw = 0.6'); await sleep(300);
  await A.keyboard.down('w'); await sleep(200);
  const wobble = (p: Page) => p.evaluate(`new Promise((ok) => { const t0 = performance.now(); let m = 0, last; (function f() {
    const v = __game.session.views, r = v.get(${b}), c = v.get(${a}), o = [r.x - c.x, r.y - c.y, r.z - c.z];
    if (last) m = Math.max(m, Math.hypot(o[0] - last[0], o[1] - last[1], o[2] - last[2])); last = o;
    performance.now() - t0 < 900 ? requestAnimationFrame(f) : ok(m); })(); })`) as Promise<number>;
  const w = await Promise.all([wobble(A), wobble(B)]);
  console.log(`举着人跑，相邻帧最大跳变：A ${w[0].toFixed(4)}m，B ${w[1].toFixed(4)}m`);
  assert.ok(Math.max(...w) < 0.03);
  await A.keyboard.up('w');
  await A.keyboard.press('t'); await sleep(300); await shot(A, '7-carry-overhead'); await A.keyboard.press('t');
  await B.keyboard.press('Space', { delay: 60 }); await sleep(900);
  assert.equal(await get(A, `views.get(${a}).holding`), 0, '跳跃应能挣脱');

  // 第三人称与环绕预览
  const cam = () => A.evaluate('({ x: __game.camera.position.x, z: __game.camera.position.z })') as Promise<{ x: number; z: number }>;
  const side = async () => { // 镜头在人物前方多远（负数为后方）
    const [k, v, yaw] = [await cam(), await view(A, a), await A.evaluate('__game.input.yaw') as number];
    return -(k.x - v.x) * Math.sin(yaw) - (k.z - v.z) * Math.cos(yaw);
  };
  await walkTo(A, 0, 6, 0.4); await A.evaluate('__game.input.yaw = 0.6; __game.input.pitch = 0'); await sleep(200);
  await A.keyboard.press('t'); await sleep(600);
  const behind = await side();
  for (let i = 0; i < 5; i++) await A.mouse.wheel({ deltaY: -100 });
  await sleep(500);
  const closer = await side();
  assert.ok(behind < -2.5 && closer > behind + 1 && closer < -1, `背后 ${behind}，拉近后 ${closer}`);
  for (let i = 0; i < 5; i++) await A.mouse.wheel({ deltaY: 100 });
  await A.keyboard.press('r'); await sleep(600);
  assert.ok(await side() > 2, '环绕预览应先从前方看');
  assert.ok(await A.$('#crosshair[hidden]'));
  await A.keyboard.down('w'); await sleep(450); await shot(A, '16-orbit-walk'); await A.keyboard.up('w');
  const facing = await A.evaluate('__game.input.yaw'), c0 = await cam();
  await A.evaluate(`dispatchEvent(new MouseEvent('mousemove', { movementX: 400, movementY: 0 }))`); await sleep(200);
  const c1 = await cam();
  assert.equal(await A.evaluate('__game.input.yaw'), facing, '转镜头不应改变人物朝向');
  assert.ok(Math.hypot(c1.x - c0.x, c1.z - c0.z) > 1);
  await A.keyboard.down('q'); await A.keyboard.down('e'); await sleep(400); await shot(A, '17-orbit-arms');
  await A.keyboard.up('q'); await A.keyboard.up('e');
  await A.keyboard.press('r'); await sleep(200); assert.ok(await side() < -2, '应回到背后');
  await A.keyboard.press('t'); await sleep(200); assert.ok(Math.abs(await side()) < 0.1, '应回到第一人称');
  assert.ok(await A.$('#crosshair:not([hidden])'));

  // 举手按住 2 秒锁定，松开仍举着，再按一次放下
  const arms = async () => (await get<number>(A, `views.get(${a}).buttons`)) & 32;
  const icon = (side: string) => A.$eval(`#arm-${side}`, (e) => (e as HTMLElement).dataset.state);
  await A.keyboard.down('q'); await sleep(300); assert.equal(await icon('left'), 'raised'); await sleep(1900); await A.keyboard.up('q'); await sleep(150);
  assert.ok(await arms(), '应锁定举手'); assert.equal(await icon('left'), 'locked'); assert.equal(await icon('right'), undefined);
  await A.keyboard.down('e'); await sleep(900); await shot(A, '42-arm-icons');
  // 边举边指：图标从角上换到屏幕两侧
  const sideIcon = (s: string) => A.$eval(`#side-${s}`, (e) => (e as HTMLElement).dataset.state);
  await A.mouse.down(); await A.mouse.down({ button: 'right' }); await sleep(2300); // 比锁定所需的 2 秒长
  assert.equal(await sideIcon('left'), 'locked'); assert.equal(await sideIcon('right'), 'raised', '侧平举不应参与锁定'); assert.equal(await icon('left'), undefined);
  await shot(A, '46-side-icons');
  await A.mouse.up(); await A.mouse.up({ button: 'right' }); await sleep(150);
  assert.equal(await sideIcon('left'), undefined); assert.equal(await icon('left'), 'locked');
  await A.keyboard.up('e');
  await A.keyboard.press('q', { delay: 60 }); await sleep(150);
  assert.ok(!await arms(), '再按一次应放下'); assert.equal(await icon('left'), undefined);

  // 文字聊天：打字时不会移动，对方头顶出现气泡
  const before = await view(A, a);
  await A.keyboard.press('Enter'); await A.keyboard.type('hi www'); await sleep(200);
  await shot(A, '9-chat');
  await A.keyboard.press('Enter'); await sleep(300);
  const still = await view(A, a);
  assert.ok(Math.hypot(still.x - before.x, still.z - before.z) < 0.05, '打字时不应移动');
  assert.equal(await A.$eval('#said', (e) => e.textContent), 'hi www');
  assert.ok(await A.$('#chat[hidden]'));
  await aim(B, still.x, still.y + 1.3, still.z); await sleep(150); await shot(B, '10-bubble');
  await A.keyboard.press('Enter'); await sleep(200); await shot(A, '45-chat-empty'); await A.keyboard.press('Escape'); await sleep(100);
  if (!await A.evaluate('__game.input.active')) { await A.click('#resume', { delay: 20 }); await A.waitForFunction('__game.input.active'); }

  // 手柄：按布局逐个触发
  await A.evaluate(`(() => { const pad = { connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
    window.__pad = pad; navigator.getGamepads = () => [pad]; })()`);
  const press = (i: number, on: boolean) => A.evaluate(`__pad.buttons[${i}] = { pressed: ${on}, value: ${on ? 1 : 0} }`);
  for (const [i, bit] of [[0, 2], [1, 4], [4, 16], [5, 64], [6, 32], [7, 128]] as const) {
    await press(i, true); await sleep(80);
    assert.ok((await get<number>(A, `views.get(${a}).buttons`)) & bit, `手柄键 ${i}`);
    await press(i, false); await sleep(80);
  }
  await A.evaluate('__game.input.yaw += Math.PI'); // 背对 B，免得被挡住
  const p0 = await view(A, a);
  await A.evaluate('__pad.axes = [0, -1, 0, 0]'); await press(10, true); await sleep(60); await press(10, false); await sleep(300);
  assert.ok(await speed(A, a) > 3, 'L3 应锁定奔跑');
  await A.evaluate('__pad.axes = [0, 0, 0, 0]');
  assert.ok(Math.hypot((await view(A, a)).x - p0.x, (await view(A, a)).z - p0.z) > 1);
  await sleep(300); await press(11, true); await sleep(60); await press(11, false); await sleep(500);
  assert.ok((await view(A, a)).h < 1.1, 'R3 应坐下');
  await press(9, true); await sleep(60); await press(9, false); await sleep(100);
  assert.ok(await A.$('#pause:not([hidden])'), 'Start 应打开菜单');
  await shot(A, '8-help');
  await press(9, true); await sleep(60); await press(9, false); await sleep(100);
  assert.ok(await A.$('#pause[hidden]'), 'Start 应关闭菜单');
});

// 端到端：3 个真实浏览器页面联机，其中 B 有 120ms 延迟。截图存到 test/shots。
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import type { Page } from 'puppeteer-core';
import { launch } from './harness.ts';

const { open, play, view, idOf, walkTo, shot, run } = await launch(3978);
/** 逐帧记录 rider 相对 carrier 的水平偏移，返回最大相邻帧跳变与总漂移 */
const jitter = (page: Page, rider: number, carrier: number, ms: number) => page.evaluate(`new Promise((ok) => {
  const t0 = performance.now(), start = {...__game.session.views.get(${carrier})}; let last, first, jump = 0, drift = 0, gap = 0, frames = 0, travelled = 0;
  (function f() {
    const v = __game.session.views, r = v.get(${rider}), c = v.get(${carrier}), o = [r.x - c.x, r.z - c.z];
    first ??= o; if (last) jump = Math.max(jump, Math.hypot(o[0] - last[0], o[1] - last[1]));
    drift = Math.max(drift, Math.hypot(o[0] - first[0], o[1] - first[1])); gap = Math.max(gap, Math.abs(r.y - c.y - c.h));
    travelled = Math.hypot(c.x - start.x, c.z - start.z); last = o; frames++;
    performance.now() - t0 < ${ms} ? requestAnimationFrame(f) : ok({ jump, drift, gap, frames, travelled }); })(); })`) as Promise<{ jump: number; drift: number; gap: number; frames: number; travelled: number }>;

await run(async () => {
  const lobby = await open('阿岩');
  await sleep(300);
  await shot(lobby, '1-lobby');
  const A = lobby;
  await A.click('#create'); await play(A);
  const code = await A.$eval('#room-code', (e) => e.textContent);
  assert.match(code!, /^[A-Z]{4}$/);
  assert.ok(A.url().includes(`room=${code}`));

  const [B, C] = await Promise.all([open('小波', `?room=${code}&lag=120`), open('Cici', `?room=${code}`)]);
  for (const [p, color] of [[B, 5], [C, 3]] as const) {
    await p.$eval(`#colors input[value="${color}"]`, (e) => (e as HTMLInputElement).click());
    await p.click('#join'); await play(p);
  }
  const [a, b, c] = [await idOf(A), await idOf(B), await idOf(C)];
  assert.equal((await A.$$('#roster li')).length, 3);

  // 高延迟下的预测：手感即时且修正几乎为零
  await B.bringToFront();
  // 三个页面同时加载时画面会停顿，指令断流后修正必然变大；等连续 1 秒没有长帧再测
  await B.evaluate(`new Promise((ok, no) => { const t0 = performance.now(); let l = t0, since = t0; (function f() { const n = performance.now(); if (n - l > 100) since = n; l = n;
    if (n - since > 1000) ok(); else if (n - t0 > 15000) no(new Error('加载后画面一直不稳定')); else requestAnimationFrame(f); })(); })`);
  await B.evaluate('__game.session.maxCorrection = 0');
  await walkTo(B, 6, 12);
  await B.keyboard.down('Shift'); await B.keyboard.down('Space'); await walkTo(B, 2, 11); await B.keyboard.up('Space'); await B.keyboard.up('Shift');
  const correction = await B.evaluate('__game.session.maxCorrection') as number;
  const corner = await B.$eval('#stats', (e) => e.textContent!);
  assert.ok(Number(/延迟 (\d+) ms/.exec(corner)?.[1]) >= 115, `右下角的延迟不对：${corner}`);
  console.log(`120ms 延迟下最大预测修正 ${correction.toFixed(5)} m`);
  assert.ok(correction < 0.05);

  // 其他人看到的位置一致
  await sleep(500);
  const seen = await view(A, b), self = await view(B, b);
  assert.ok(Math.hypot(seen.x - self.x, seen.z - self.z) < 0.05, '两端位置不一致');

  // 叠罗汉：A 蹲下，B 跳到 A 头上，A 站起来带着 B 跑
  await walkTo(A, 2, 8.5); await A.keyboard.down('ControlLeft'); await sleep(700);
  await walkTo(C, 5.5, 7);
  await C.evaluate(`__game.input.yaw = Math.atan2(3.5, -1.5)`);
  const base = await view(B, a);
  await walkTo(B, base.x, base.z, 0.75); await sleep(400);
  const at = await view(B, b);
  await B.evaluate(`__game.input.yaw = Math.atan2(${at.x - base.x}, ${at.z - base.z})`);
  await B.keyboard.down('Space'); await sleep(260); await B.keyboard.down('w');
  await B.evaluate(`new Promise((ok) => { const t0 = performance.now(); (function f() { const v = __game.session.views, m = v.get(${b}), o = v.get(${a});
    Math.hypot(m.x - o.x, m.z - o.z) < 0.25 || performance.now() - t0 > 1500 ? ok() : requestAnimationFrame(f); })(); })`);
  await B.keyboard.up('w'); await B.keyboard.up('Space');
  await sleep(800);
  await A.keyboard.up('ControlLeft'); await sleep(500);
  for (const [p, n] of [[A, 'A'], [B, 'B'], [C, 'C']] as const) {
    const r = await view(p, b), k = await view(p, a);
    assert.ok(Math.abs(r.y - k.y - 1.5) < 0.05, `${n} 看到的 B 没站在 A 头上：${JSON.stringify({ r, k })}`);
  }
  await C.mouse.down({ button: 'right' }); await B.keyboard.down('q'); await B.keyboard.down('e'); await A.keyboard.down('q');
  await sleep(400);
  await Promise.all([shot(C, '2-stack'), shot(A, '3-first-person')]);
  await C.mouse.up({ button: 'right' });

  await A.evaluate('__game.input.yaw = Math.PI / 2 * 0.2');
  await A.keyboard.down('w');
  const stats = await Promise.all([A, B, C].map((p) => jitter(p, b, a, 1500)));
  await A.keyboard.up('w');
  stats.forEach((s, i) => console.log(`${'ABC'[i]} 视角：同行 ${s.travelled.toFixed(1)}m/${s.frames} 帧，相邻帧最大跳变 ${s.jump.toFixed(4)}m，漂移 ${s.drift.toFixed(4)}m，头脚间隙 ${s.gap.toFixed(4)}m`));
  for (const s of stats) assert.ok(s.travelled > 1.5 && s.jump < 0.03 && s.drift < 0.1 && s.gap < 0.05, JSON.stringify(s));

  // 第三人称 + 坐下
  await B.keyboard.up('q'); await B.keyboard.up('e');
  await C.keyboard.press('t'); await C.keyboard.press('z'); await C.evaluate('__game.input.pitch = -0.25'); await C.keyboard.press('F3'); await sleep(700);
  assert.ok((await view(C, c)).h < 1.1);
  await shot(C, '4-sit-third-person');

  // 断线重连：杀掉连接后自动恢复，仍是同一角色
  const before = await view(C, c);
  await C.evaluate('window.__old = __game.session; __game.net.ws.close()');
  await C.waitForSelector('#offline:not([hidden])', { timeout: 2000 }); await shot(C, '44-offline');
  await C.waitForFunction('__game.session !== __old && __game.session.views.size === 3', { timeout: 8000 });
  await sleep(300);
  const after = await view(C, c);
  assert.equal(await idOf(C), c);
  assert.ok(Math.hypot(after.x - before.x, after.z - before.z) < 0.1, '重连后位置变了');
  assert.ok(await C.$('#offline[hidden]'), '重连后断线图标应消失');

  await A.close(); await sleep(400);
  assert.equal((await C.$$('#roster li')).length, 2);
});

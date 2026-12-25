// 端到端（走 HTTPS）：三人语音、距离衰减、静音、对讲机、踢与抛投、夜里的手电、重连。Chrome 的假麦克风会持续发出提示音。
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import type { Page } from 'puppeteer-core';
import { launch } from './harness.ts';

const { open, play, view, idOf, walkTo, shot, run } = await launch(3973, { secure: true, env: { TIME_OF_DAY: '0.8' } });
type Stats = { state: string; level: number; gain: number; radio: number; cutoff: number; pan: number };
const get = <T>(p: Page, expr: string) => p.evaluate(`__game.${expr}`) as Promise<T>;
const aim = (p: Page, x: number, y: number, z: number) => p.evaluate(`(() => { const g = __game, v = g.session.views.get(g.session.id), dx = ${x} - v.x, dz = ${z} - v.z;
  g.input.yaw = Math.atan2(-dx, -dz); g.input.pitch = Math.atan2(${y} - v.y - 1.35, Math.hypot(dx, dz)); })()`);
/** 取一段时间内听到的最大音量（假麦克风的声音是间断的） */
const loudest = (p: Page, id: number, ms = 1500) => p.evaluate(`new Promise((ok) => { const t0 = performance.now(); let m = 0; (function f() {
  m = Math.max(m, __game.voice.level(${id})); performance.now() - t0 < ${ms} ? setTimeout(f, 16) : ok(m); })(); })`) as Promise<number>;
const connected = (p: Page, id: number) => p.waitForFunction(`__game.voice.stats(${id})?.state === 'connected'`, { timeout: 10_000 });
async function pick(p: Page, id: number) {
  const t = await get<{ x: number; y: number; z: number }>(p, `session.props.get(${id})`);
  await walkTo(p, t.x, t.z, 0.8); await sleep(250); await aim(p, t.x, t.y, t.z); await sleep(100);
  await p.mouse.click(400, 300, { delay: 60 });
  await p.waitForFunction(`__game.session.views.get(__game.session.id).holding === ${-id}`, { timeout: 3000 }); // 三个页面同时跑时，结果可能晚几百毫秒才到
  await p.evaluate('__game.input.pitch = 0');
}

await run(async () => {
  const mic = (p: Page) => p.$eval('#mic', (e) => (e as HTMLElement).dataset.state);
  const A = await open('阿岩'); await A.click('#create'); await play(A);
  const code = await A.$eval('#room-code', (e) => e.textContent);
  const B = await open('小波', `?room=${code}`); await B.click('#join'); await play(B);
  const C = await open('石头', `?room=${code}`); await C.click('#join'); await play(C);
  const [a, b, c] = await Promise.all([A, B, C].map(idOf));
  assert.equal(await A.evaluate('isSecureContext'), true);
  await Promise.all([connected(A, b), connected(A, c), connected(B, a), connected(B, c), connected(C, a), connected(C, b)]);
  const heard = await Promise.all([loudest(A, b), loudest(B, a), loudest(C, a), loudest(C, b)]);
  console.log('三人互相听到的音量', heard.map((v) => v.toFixed(2)).join(' '));
  assert.ok(Math.min(...heard) > 0.1);
  assert.equal(await mic(A), 'on');

  // 右下角的帧率、丢包率、延迟都有数值
  await A.waitForFunction(`/^帧率 \\d+ +丢包 [\\d.]+% +延迟 \\d+ ms$/.test(document.getElementById('stats').textContent)`, { timeout: 5000 });
  console.log(await A.$eval('#stats', (e) => e.textContent));

  // 静音后对方听不到，恢复后又能听到
  await A.keyboard.press('v'); await sleep(300); // 等路上的最后一点声音到达
  await B.waitForFunction(`__game.voice.level(${a}) < 0.03`, { timeout: 3000 }); // 音量表逐帧回落，帧率低时要等久一点
  assert.ok(await loudest(B, a) < 0.03, '静音后仍有声音');
  assert.equal(await mic(A), 'muted'); await shot(A, '43-muted');
  await A.keyboard.press('v'); await sleep(300); assert.ok(await loudest(B, a) > 0.1);

  // 各拿一台对讲机，B 走远：直达声音变小变闷，对讲机仍然清楚
  await pick(A, 11); await pick(B, 12);
  const near = await get<Stats>(B, `voice.stats(${a})`);
  await walkTo(B, -8, 20, 0.4); await sleep(500);
  const far = await get<Stats>(B, `voice.stats(${a})`), pa = await view(B, a), pb = await view(B, b);
  console.log(`相距 ${Math.hypot(pa.x - pb.x, pa.z - pb.z).toFixed(1)}m：增益 ${near.gain.toFixed(2)}→${far.gain.toFixed(2)}，截止频率 ${near.cutoff | 0}→${far.cutoff | 0}`);
  assert.ok(far.gain < near.gain * 0.6 && far.cutoff < near.cutoff * 0.7 && far.radio < 0.01);
  await A.mouse.move(400, 300); await A.mouse.down(); await sleep(500);
  assert.ok((await get<Stats>(B, `voice.stats(${a})`)).radio > 0.8, 'B 应从对讲机听到 A');
  await shot(A, '11-radio');
  await A.mouse.up(); await sleep(500);
  assert.ok((await get<Stats>(B, `voice.stats(${a})`)).radio < 0.05, '松开后应停止');
  // 拿着对讲机打字，远处也能看到
  await A.keyboard.press('Enter'); await A.keyboard.type('over'); await A.keyboard.press('Enter'); await sleep(200);
  assert.equal(await B.$eval('#said', (e) => e.textContent), '阿岩：over');
  // 走进隔音房间：直达声、对讲机、文字都断开
  await walkTo(B, -7, 16, 0.4); await walkTo(B, -3, 17.4, 0.2); await aim(B, -3, 1.8, 18.45); await sleep(100);
  await B.mouse.click(400, 300, { delay: 60 }); await sleep(500); await walkTo(B, -3, 20, 0.4); await sleep(200);
  assert.equal(await get(B, `session.views.get(${b}).holding`), 0, '转门应卸下对讲机');
  await A.mouse.down(); await sleep(700);
  const sealed = await get<Stats>(B, `voice.stats(${a})`);
  assert.ok(sealed.gain < 0.001 && sealed.radio < 0.001, `隔音房间里仍有声音 ${sealed.gain} ${sealed.radio}`);
  await A.mouse.up(); await sleep(2800);
  await A.keyboard.press('Enter'); await A.keyboard.type('hey'); await A.keyboard.press('Enter'); await sleep(200);
  assert.notEqual(await B.$eval('#said', (e) => e.textContent), '阿岩：hey');

  // 夜里的手电
  await pick(C, 8);
  await C.evaluate('__game.input.yaw = 0'); await sleep(300); await shot(C, '12-night-off');
  await C.mouse.click(400, 300, { delay: 60 }); await sleep(400); await shot(C, '13-night-on');
  assert.equal(await get(A, 'session.props.get(8).on'), true);
  const pc = await view(A, c); await aim(A, pc.x, pc.y + 1, pc.z); await sleep(200); await shot(A, '14-night-other');

  // 踢：长按出现蓄力条，松手球飞出去；举过头顶则是抛投
  await C.mouse.click(400, 300, { button: 'right', delay: 60 }); await sleep(300);
  for (const how of ['kick', 'throw']) {
    await pick(C, how === 'kick' ? 1 : 2);
    await C.evaluate('__game.input.yaw = -1.2');
    if (how === 'throw') { await C.keyboard.down('q'); await sleep(400); }
    await C.mouse.down({ button: 'right' }); await sleep(1100);
    assert.ok(await C.$('#windup:not([hidden])'), '应显示蓄力条');
    const cv = await view(A, c); await aim(A, cv.x, cv.y + 0.8, cv.z); await sleep(100); await shot(A, `15-${how}`);
    await C.mouse.up({ button: 'right' }); await sleep(900); await C.keyboard.up('q');
    const o = await get<{ x: number; z: number }>(A, `session.props.get(${how === 'kick' ? 1 : 2})`), d = Math.hypot(o.x - cv.x, o.z - cv.z);
    console.log(`${how} 0.9 秒后飞出 ${d.toFixed(1)}m`);
    assert.ok(d > 4 && await C.$('#windup[hidden]'));
  }

  // 断线重连后语音恢复
  await B.evaluate('__game.net.ws.close()'); await sleep(1500);
  await Promise.all([connected(A, b), connected(B, a), connected(C, b)]);
  assert.ok(await loudest(A, b) > 0.1, '重连后应能听到');
  await C.close(); await sleep(500);
  assert.equal(await get(A, `voice.stats(${c})`), undefined, '离开的人应断开');
});

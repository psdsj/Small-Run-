// 浏览器测试共用：启动开发服务器和 Chrome，打开联机页面。
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import puppeteer, { type Page } from 'puppeteer-core';

export type View = { x: number; y: number; z: number; h: number };
/** secure：改用自签名 HTTPS 端口；env：额外的服务器环境变量 */
export async function launch(PORT: number, { secure = false, env = {} as Record<string, string> } = {}) {
const URL = secure ? `https://localhost:${PORT + 443}/` : `http://localhost:${PORT}/`;
const chrome = [process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find((p) => p && existsSync(p));
assert.ok(chrome, '找不到 Chrome，请设置 CHROME 环境变量');
mkdirSync('test/shots', { recursive: true });
const server = spawn(process.execPath, ['server/index.ts', '--dev'], { env: { ...process.env, PORT: String(PORT), ...env }, stdio: ['ignore', 'pipe', 'inherit'] });
await once(server.stdout, 'data');
const browser = await puppeteer.launch({
  executablePath: chrome, headless: true, acceptInsecureCerts: secure,
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--window-size=960,540'],
});

// 无头 Chrome 的鼠标锁定也会调用系统的 ClipCursor，把真实鼠标困在 800×600 里，中断测试后还不会解除。
// 所以换成页面内的模拟，绝不能让测试碰到真的 requestPointerLock。
const FAKE_POINTER_LOCK = `(() => {
  let held = null;
  const set = (el) => { if (el === held) return; held = el; setTimeout(() => document.dispatchEvent(new Event('pointerlockchange'))); };
  Object.defineProperty(Document.prototype, 'pointerLockElement', { configurable: true, get: () => held });
  Element.prototype.requestPointerLock = async function () { set(this); };
  Document.prototype.exitPointerLock = () => set(null);
  // 点击前的光标移动不应转动视角；要转视角的测试会自己派发 mousemove
  addEventListener('mousemove', (e) => { if (held && e.isTrusted) e.stopImmediatePropagation(); }, true);
})()`;

const errors: string[] = [];
async function open(name: string, query = '') {
  const page = await (await browser.createBrowserContext()).newPage();
  await page.setViewport({ width: 960, height: 540 });
  await page.evaluateOnNewDocument(FAKE_POINTER_LOCK);
  page.on('pageerror', (e) => errors.push(`${name}: ${e}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`${name}: ${m.text()}`); });
  await page.goto(URL + query, { waitUntil: 'load' });
  await page.type('#name', name);
  return page;
}
const play = async (page: Page) => {
  await page.waitForSelector('#hud:not([hidden])', { timeout: 10_000 });
  await page.waitForFunction('__game.session.views.size > 0');
  await sleep(200);
  if (!await page.evaluate('__game.input.active')) await page.click('#resume', { delay: 20 });
  await page.waitForFunction('__game.input.active', { timeout: 5000 });
};
const view = (page: Page, id: number) => page.evaluate(`(({x,y,z,h})=>({x,y,z,h}))(__game.session.views.get(${id}))`) as Promise<View>;
const idOf = (page: Page) => page.evaluate('__game.session.id') as Promise<number>;
/** 朝目标走，直到距离小于 stop */
async function walkTo(page: Page, x: number, z: number, stop = 0.25) {
  await page.keyboard.down('w');
  await page.evaluate(`new Promise((ok, no) => { const t0 = performance.now(); (function f() {
    const g = __game, v = g.session.views.get(g.session.id), dx = ${x} - v.x, dz = ${z} - v.z;
    if (Math.hypot(dx, dz) < ${stop}) return ok(); if (performance.now() - t0 > 12000) return no(new Error('走不到 ${x},${z}，停在 ' + v.x + ',' + v.z));
    g.input.yaw = Math.atan2(-dx, -dz); requestAnimationFrame(f); })(); })`);
  await page.keyboard.up('w');
}
/** 从菜单里前往另一个环境，然后回到游戏 */
async function travel(page: Page, env: string) {
  await page.evaluate('document.exitPointerLock()');
  await page.waitForSelector('#pause:not([hidden])');
  const at = await page.evaluate('__game.session.state.x') as number;
  await page.$eval(`#places [data-env="${env}"]`, (b) => (b as HTMLElement).click());
  await page.waitForFunction(`Math.abs(__game.session.state.x - ${at}) > 500`, { timeout: 15_000 });
  await sleep(500);
  if (!await page.evaluate('__game.input.active')) await page.click('#resume', { delay: 20 });
  await page.waitForFunction('__game.input.active', { timeout: 5000 });
}
const shot = (page: Page, name: string) => page.screenshot({ path: `test/shots/${name}.png` as `${string}.png` });

/** 运行测试主体；失败时给每个页面截图。 */
const run = async (main: () => Promise<void>) => {
  try { await main(); assert.deepEqual(errors, []); console.log('全部通过'); } catch (e) {
    for (const [i, ctx] of browser.browserContexts().entries()) for (const p of await ctx.pages()) if (p.url().startsWith(URL)) await shot(p, `fail-${PORT}-${i}`).catch(() => {});
    console.error(e, errors);
    process.exitCode = 1;
  } finally { await browser.close(); server.kill(); }
};
return { open, play, view, idOf, travel, walkTo, shot, run };
}

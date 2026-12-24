// 启动器窗口：创建服务器、复制地址、显示在线玩家、加入、关闭，关窗口后全部退出；截图在 test/shots。
// 不要与 test/menu.test.ts 同时运行：两者都会构建网页，Vite 不允许同一项目同时构建两次。
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import puppeteer from 'puppeteer-core';
import WebSocket from 'ws';
import { PROTOCOL_VERSION } from '../shared/protocol.ts';

const MENU = 'http://127.0.0.1:3968';
const chrome = [process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find((p) => p && existsSync(p));
assert.ok(chrome, '找不到 Chrome，请设置 CHROME 环境变量');
mkdirSync('test/shots', { recursive: true });
const env = { ...process.env, NO_OPEN: '1', MENU_PORT: '3968', PORT: '3967', HTTPS_PORT: '' };
// Windows 上连同双击入口一起验证；wscript 会等启动器退出才结束
const menu = process.platform === 'win32'
  ? spawn('wscript', ['开始游戏.vbs'], { env, stdio: 'ignore' })
  : spawn(process.execPath, ['scripts/launch.mjs'], { env, stdio: 'ignore' });
const exited = once(menu, 'exit');
const alive = (url: string) => fetch(url).then(() => true, () => false);
for (let i = 0; i < 100 && !await alive(MENU); i++) await sleep(100);

const browser = await puppeteer.launch({ executablePath: chrome, headless: true });
try {
  await browser.defaultBrowserContext().overridePermissions(MENU, ['clipboard-read', 'clipboard-write', 'clipboard-sanitized-write']);
  const page = await browser.newPage(), errors: string[] = [];
  page.setDefaultTimeout(10_000);
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('dialog', (d) => void d.accept());
  await page.setViewport({ width: 544, height: 760 });
  await page.goto(MENU);
  await page.screenshot({ path: 'test/shots/menu-start.png' });
  await page.click('#create');
  await page.waitForSelector('#on:not([hidden])', { timeout: 20_000 });

  const address = await page.$eval('#addresses input', (i) => (i as HTMLInputElement).value);
  await page.click('#addresses button');
  await page.waitForFunction('document.querySelector("#addresses button").textContent === "已复制"');
  assert.equal(await page.evaluate('navigator.clipboard.readText()'), address);

  const ws = new WebSocket('ws://localhost:3967/ws');
  await once(ws, 'open');
  ws.send(JSON.stringify({ t: 'hello', v: PROTOCOL_VERSION, name: '小明', color: 1, room: null, token: null }));
  await page.waitForFunction('document.querySelector("#rooms").textContent.includes("小明")');
  await page.click('#log-box summary');
  await page.screenshot({ path: 'test/shots/menu-running.png', fullPage: true });
  await page.setViewport({ width: 375, height: 860 });
  assert.ok(await page.evaluate('document.documentElement.scrollWidth <= innerWidth'), '窄窗口下横向溢出');
  ws.close();
  await page.waitForSelector('#nobody:not([hidden])');

  // 停在大厅的游戏页也算开着；关掉后提示消失
  const game = await browser.newPage();
  await game.goto('http://localhost:3967/');
  await page.bringToFront();
  await sleep(300);
  await page.click('#play');
  await page.waitForSelector('#already:not([hidden])');
  await page.screenshot({ path: 'test/shots/menu-already.png' });
  await game.close();
  await page.waitForSelector('#already', { hidden: true });

  await page.click('#tab-guest');
  await page.type('#address', 'http://127.0.0.1:1');
  await page.click('#join');
  await page.waitForFunction('document.querySelector("#join-error").textContent.includes("连不上")');
  await page.$eval('#address', (i, v) => { (i as HTMLInputElement).value = v; }, address);
  await page.click('#join');
  await page.waitForSelector('#joined:not([hidden])');
  await page.screenshot({ path: 'test/shots/menu-join.png' });

  await page.click('#tab-host');
  await page.click('#stop');
  await page.waitForSelector('#create:not([hidden]):not([disabled])');
  assert.equal(await alive('http://localhost:3967/'), false);
  await page.click('#create');
  await page.waitForSelector('#on:not([hidden])', { timeout: 20_000 });
  assert.deepEqual(errors, []);

  await page.close({ runBeforeUnload: false }); // 关窗口：启动器和服务器都应退出
  assert.ok(await Promise.race([exited, sleep(10_000, null, { ref: false })]), '关闭窗口后启动器没有退出');
  assert.equal(await alive('http://localhost:3967/'), false);
  console.log('全部通过');
} finally {
  await browser.close(); // 页面随之断开，启动器会自行退出
}

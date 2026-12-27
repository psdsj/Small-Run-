// 按住左 Alt 呼出光标：用假的 document 和 window 测状态切换，浏览器的鼠标锁定是异步的。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Input } from '../client/src/player/input.ts';
import { DEV_TOOLS } from '../shared/flags.ts';

const wait = () => new Promise((r) => setTimeout(r, 5));

async function setup() {
  let deny = false;
  const win = new EventTarget(), change = (to: unknown) => setTimeout(() => { doc.pointerLockElement = to; doc.dispatchEvent(new Event('pointerlockchange')); });
  const canvas = { requestPointerLock: async () => { if (deny) throw new Error('不让锁'); change(canvas); await wait(); } };
  const doc = Object.assign(new EventTarget(), { pointerLockElement: null as unknown, activeElement: null, exitPointerLock: () => change(null) });
  Object.assign(globalThis, { window: win, document: doc });
  const seen: boolean[] = [], input = new Input(canvas as unknown as HTMLCanvasElement, (a) => seen.push(a));
  input.enabled = true; await canvas.requestPointerLock(); seen.length = 0;
  const key = (type: string, code: string) => win.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { code, repeat: false }));
  return { input, seen, key, doc, canvas, win, deny: () => { deny = true; } };
}

test('按住左 Alt 放出光标，走动不断、不弹菜单；松开收回', { skip: !DEV_TOOLS }, async () => {
  const g = await setup();
  g.key('keydown', 'KeyW'); g.key('keydown', 'AltLeft'); await wait();
  assert.equal(g.doc.pointerLockElement, null); assert.ok(g.input.active); assert.equal(g.input.sample().mz, 1);
  g.key('keyup', 'AltLeft'); await wait(); await wait();
  assert.equal(g.doc.pointerLockElement, g.canvas); assert.equal(g.input.sample().mz, 1); assert.deepEqual(g.seen, []);
});

test('左 Alt：快速点按不闪菜单；锁不回去或切走窗口时回到菜单', { skip: !DEV_TOOLS }, async () => {
  const g = await setup();
  g.key('keydown', 'AltLeft'); g.key('keyup', 'AltLeft'); await wait(); await wait();
  assert.equal(g.doc.pointerLockElement, g.canvas); assert.deepEqual(g.seen, []);
  g.key('keydown', 'AltLeft'); await wait(); g.win.dispatchEvent(new Event('blur')); assert.deepEqual(g.seen, [false]); assert.ok(!g.input.active);
  const h = await setup();
  h.key('keydown', 'AltLeft'); await wait(); h.deny(); h.key('keyup', 'AltLeft'); await wait();
  assert.deepEqual(h.seen, [false]); assert.ok(!h.input.active);
});

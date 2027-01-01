import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bindable, defaultBindings, keyName, parseBindings, rebind } from '../client/src/player/bindings.ts';

test('改键：键已有用途时对调，不会有动作没有键', () => {
  const from = defaultBindings();
  assert.deepEqual(rebind(from, 'jump', 0, 'KeyF').jump, ['KeyF']);
  const swapped = rebind(from, 'jump', 0, 'KeyC');
  assert.deepEqual([swapped.jump, swapped.crouch], [['KeyC'], ['ControlLeft', 'Space']]);
  assert.deepEqual(rebind(from, 'crouch', 0, 'KeyC').crouch, ['KeyC', 'ControlLeft']);
  assert.deepEqual(rebind(from, 'jump', 0, 'Space'), from);
  assert.deepEqual(from, defaultBindings(), '不应改动原来的键位');
});

test('读取保存的键位：缺的补默认，坏的不采用', () => {
  const changed = rebind(defaultBindings(), 'use', 0, 'KeyF');
  assert.deepEqual(parseBindings(JSON.stringify(changed)), changed);
  assert.deepEqual(parseBindings('{"jump":["KeyF"]}').jump, ['KeyF']);
  for (const bad of [null, 'null', '{', '[]', '{"jump":["Escape"]}', '{"jump":[1]}', '{"jump":[]}', '{"jump":["KeyW"]}']) {
    assert.deepEqual(parseBindings(bad), defaultBindings(), String(bad));
  }
});

test('保留的键不能用，键名可读', () => {
  for (const k of ['Escape', 'Tab', 'AltLeft', 'MetaLeft', 'F4', 'F12', '', 'Mouse9']) assert.ok(!bindable(k), k);
  for (const k of ['KeyF', 'Space', 'Mouse3', 'ArrowUp', 'Numpad0', 'Slash']) assert.ok(bindable(k), k);
  assert.deepEqual(['KeyF', 'Digit1', 'Numpad0', 'Mouse2', 'Enter'].map(keyName), ['F', '1', '小键盘 0', '鼠标右键', 'Enter']);
});

test('相册：相片带白边；满了先删最旧的；下载的文件名带拍摄时间', async () => {
  const { fileName, overflow, photoSize } = await import('../client/src/album.ts');
  assert.deepEqual(photoSize(1280, 720), { w: 1280, h: 720, edge: 65 });
  assert.deepEqual(photoSize(3840, 2160), { w: 1920, h: 1080, edge: 97 }, '太大的画面缩到 1920 宽');
  assert.deepEqual(overflow([3, 5, 8, 9], 2), [3, 5]);
  assert.deepEqual(overflow([3, 5], 2), []);
  assert.equal(fileName(new Date(2027, 0, 1, 9, 30, 5).getTime()), 'BigWalk-20270101-093005.png');
});

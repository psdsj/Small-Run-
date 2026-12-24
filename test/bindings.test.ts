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

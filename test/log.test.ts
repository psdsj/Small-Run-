import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { entries, log, logError, logWarning, MAX_ENTRIES, onLog } from '../client/src/log.ts';
import { DEV_TOOLS } from '../shared/flags.ts';

const skip = !DEV_TOOLS && '测试功能关闭时不保存日志';
beforeEach(() => { entries.length = 0; onLog(() => {}); });

test('三档日志按先后保存，错误带上堆栈，转不了的对象不会抛出', { skip }, () => {
  const loop: Record<string, unknown> = {}; loop.self = loop;
  log('进入房间', { id: 1 }, undefined); logWarning('循环', loop); logError('出错', new Error('坏了'));
  assert.deepEqual(entries.map((e) => e.level), ['log', 'warning', 'error']);
  assert.equal(entries[0].text, '进入房间 {"id":1} undefined');
  assert.match(entries[2].text, /坏了[\s\S]*log\.test\.ts/);
});

test('连续重复的合并成一条，不同档的不合并', { skip }, () => {
  const added: boolean[] = [];
  onLog((_, isNew) => added.push(isNew));
  log('一样'); log('一样'); logWarning('一样');
  assert.deepEqual(entries.map((e) => e.count), [2, 1]);
  assert.deepEqual(added, [true, false, true]);
});

test('超出上限时丢掉最早的', { skip }, () => {
  for (let i = 0; i < MAX_ENTRIES + 3; i++) log(`第 ${i} 条`);
  assert.equal(entries.length, MAX_ENTRIES);
  assert.equal(entries[0].text, '第 3 条');
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as balance from '../client/src/levels/balance/sounds.ts';
import { rightSound, waitSound, wrongSound } from '../client/src/levels/fog-glass/result-sounds.ts';
import { morseSound } from '../client/src/levels/maze/morse-sound.ts';
import { previews } from '../client/src/world/sounds.ts';
import { stepPreviews } from '../client/src/world/steps.ts';
import { keyOf, setUsualVolumes, volumeOf, volumes } from '../client/src/world/volumes.ts';
import { DEV_TOOLS } from '../shared/flags.ts';
import { builtIn } from '../shared/panels.ts';
import { SOUND_PARAMS } from '../shared/world/sound-params.ts';

test('每个音量都管着一种声音，除了小球滚动和撞墙，每种声音都有音量管', { skip: !DEV_TOOLS }, () => {
  const all = [...Object.values(previews), ...Object.values(stepPreviews), balance.dropSound, balance.creakSound, rightSound, wrongSound, () => waitSound(0), () => morseSound(0)!];
  const keys = new Set(all.map((make) => keyOf(make())));
  assert.ok(!keys.has(undefined));
  for (const make of [balance.rollSound, balance.hitSound]) assert.equal(keyOf(make()), undefined);
  // all 管全部；radio 不是波形；reel 在画面类里生成，不需要浏览器的测试建不出来
  assert.deepEqual([...keys, 'all', 'radio', 'reel'].sort(), Object.keys(SOUND_PARAMS).sort());
});

test('音量相乘；服务器下发的默认值不盖掉自己正调着的', () => {
  setUsualVolumes({ ...builtIn('sounds'), grass: 0.5 });
  assert.equal(volumeOf('grass'), 0.5); assert.equal(volumeOf(undefined), 1);
  volumes.all = 2;
  assert.equal(volumeOf('grass'), 1);
  setUsualVolumes({ ...builtIn('sounds'), grass: 3 });
  assert.equal(volumeOf('grass'), 1);
});

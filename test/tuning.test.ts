import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import type { WebSocket } from 'ws';
import { Rooms } from '../server/room.ts';
import { Tuning } from '../server/tuning.ts';
import { DEV_TOOLS } from '../shared/flags.ts';
import { parseParty } from '../shared/levels/level.ts';
import { builtIn, PANEL_IDS, PANELS } from '../shared/panels.ts';
import type { ClientMsg, ServerMsg } from '../shared/protocol.ts';

const dir = mkdtempSync(join(tmpdir(), 'bigwalk-tuning-')), file = join(dir, 'tuning.json');
after(() => rmSync(dir, { recursive: true }));
const onDisk = () => JSON.parse(readFileSync(file, 'utf8'));

test('每个面板的默认值都在自己的范围里', () => {
  for (const id of PANEL_IDS) for (const [k, p] of Object.entries(PANELS[id])) assert.ok(p.value >= p.min && p.value <= p.max, `${id} ${k}`);
});

test('保存：只记与默认不同的，重启后还在；改回默认就去掉；各面板互不影响', () => {
  const t = new Tuning(file);
  assert.deepEqual(t.load('balance'), builtIn('balance'));
  assert.ok(t.save('balance', { ...builtIn('balance'), maxTilt: 4 })); assert.ok(t.save('lights', { ...builtIn('lights'), torch: 20 }));
  assert.deepEqual(onDisk(), { balance: { maxTilt: 4 }, lights: { torch: 20 } });
  assert.equal(new Tuning(file).load('balance').maxTilt, 4);
  assert.ok(t.save('balance', builtIn('balance')));
  assert.deepEqual(onDisk(), { lights: { torch: 20 } });
  assert.deepEqual(readdirSync(dir), ['tuning.json']);
});

test('保存：不认识的丢掉，越界的夹住；文件坏了就用代码里的默认值，也不覆盖它', (t) => {
  const s = new Tuning(file);
  assert.ok(s.save('lights', JSON.parse('{"torch":999,"time":0.5,"moon":"2","__proto__":1,"toString":3}')));
  assert.deepEqual(onDisk(), { lights: { torch: PANELS.lights.torch.max } });
  for (const bad of [null, [1], 'x', undefined]) assert.ok(!s.save('lights', bad));
  t.mock.method(console, 'error', () => {});
  writeFileSync(file, '{ 坏的');
  assert.deepEqual(s.load('lights'), builtIn('lights')); assert.ok(!s.save('lights', { torch: 1 }));
  assert.equal(readFileSync(file, 'utf8'), '{ 坏的');
});

test('在房间里保存：回复本人，告诉所有人；新建的房间用保存的值', { skip: !DEV_TOOLS }, () => {
  const rooms = new Rooms(2, new Tuning());
  const enter = (room = rooms.create()) => {
    const log: ServerMsg[] = [], ws = { OPEN: 1, readyState: 1, close() {}, send: (d: string) => { log.push(JSON.parse(d)); } } as unknown as WebSocket, id = room.join(ws, 'A', null)!;
    return { room, log, say: (m: ClientMsg) => room.receive(id, ws, m) };
  };
  const a = enter(), b = enter(a.room);
  a.say({ t: 'save-tuning', panel: 'balance', values: { maxTilt: 4 } });
  a.say({ t: 'save-tuning', panel: 'fog-glass', values: { fogSeconds: 7 } });
  a.say({ t: 'save-tuning', panel: 'toString' as 'balance', values: {} });
  assert.equal(a.log.filter((m) => m.t === 'saved' && m.ok).length, 2); assert.ok(!b.log.some((m) => m.t === 'saved'));
  assert.equal(b.log.findLast((m) => m.t === 'defaults')!.values.balance.maxTilt, 4);
  const c = enter();
  assert.equal(c.log.find((m) => m.t === 'balance-config')!.config.maxTilt, 4); assert.equal(c.log.find((m) => m.t === 'config')!.config.fogSeconds, 7);
});

test('参与人数：默认 2 人，不认识的不收', () => {
  assert.deepEqual([undefined, '', '2', '3', '4'].map(parseParty), [2, 2, 2, 3, 4]);
  for (const bad of ['1', '5', '02', 'x']) assert.equal(parseParty(bad), null);
});

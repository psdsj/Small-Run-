// 大地图的图钉和传送（测试功能）。
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import type { WebSocket } from 'ws';
import { Notes } from '../server/notes.ts';
import { Rooms } from '../server/room.ts';
import { DEV_TOOLS } from '../shared/flags.ts';
import { levels } from '../shared/levels/index.ts';
import { MAX_NOTE_TEXT, NOTE_REACH, parseNote } from '../shared/notes.ts';
import type { ClientMsg, ServerMsg } from '../shared/protocol.ts';
import { environments, GROUND, levelSite, terrainHeight } from '../shared/world/terrain.ts';

const dir = mkdtempSync(join(tmpdir(), 'bigwalk-notes-')), file = join(dir, 'world-notes.json');
after(() => rmSync(dir, { recursive: true }));
const pin = (text: string, x = 1, z = 2, id = 0, env = 'coast') => ({ id, env, x, z, text });

test('图钉的校验：环境要认识，坐标夹在范围里，字去掉控制符并截短', () => {
  assert.deepEqual(parseNote(pin(' 灯塔\n放这里 ', 1.234, -9999)), { id: 0, env: 'coast', x: 1.2, z: -NOTE_REACH, text: '灯塔 放这里' });
  assert.equal(parseNote(pin('长'.repeat(500)))!.text.length, MAX_NOTE_TEXT);
  for (const bad of [null, 1, [], pin(''), pin('   '), pin('a', NaN), pin('a', 1, 2, -1), pin('a', 1, 2, 1.5), pin('a', 1, 2, 0, 'mountain'), { ...pin('a'), text: 5 }]) assert.equal(parseNote(bad), null, JSON.stringify(bad));
});

test('图钉存成文件：编号往后排，能改能删，重启后还在；文件坏了不覆盖', () => {
  const notes = new Notes(file);
  assert.deepEqual(notes.list(), []);
  assert.ok(notes.apply(0, pin('一'))); assert.ok(notes.apply(0, pin('二', 5, 6, 0, 'island')));
  assert.deepEqual(new Notes(file).list(), [pin('一', 1, 2, 1), pin('二', 5, 6, 2, 'island')]);
  assert.ok(notes.apply(1, pin('改过', 3, 4, 1)));
  assert.ok(!notes.apply(1, pin('编号对不上', 3, 4, 2)), '内容里的编号要和消息的一致');
  assert.ok(!notes.apply(9, pin('没有这个', 3, 4, 9)));
  assert.ok(notes.apply(1, null)); assert.ok(!notes.apply(1, null));
  assert.ok(notes.apply(0, pin('三')));
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), [pin('二', 5, 6, 2, 'island'), pin('三', 1, 2, 3)]);
  writeFileSync(file, '{ 坏了');
  assert.ok(!notes.apply(0, pin('四')));
  assert.equal(readFileSync(file, 'utf8'), '{ 坏了');
  assert.deepEqual(notes.safeList(), []);
});

test('摆关卡的图钉：可以不写字，朝向是 0–359 的整度数；一关只能摆在一个地方，再摆就是挪', () => {
  const place = (level: string, angle: unknown, x = 0, id = 0, text = '') => ({ ...pin(text, x, 0, id, 'island'), level, angle });
  assert.deepEqual(parseNote(place('maze', 137.4)), { id: 0, env: 'island', x: 0, z: 0, text: '', level: 'maze', angle: 137 });
  assert.equal(parseNote({ ...pin('', 0, 0, 0, 'island'), level: 'maze' })!.angle, 0);
  assert.equal(parseNote(place('maze', -90))!.angle, 270); assert.equal(parseNote(place('maze', 359.6))!.angle, 0);
  for (const bad of [place('nowhere', 0), place('maze', NaN), place('maze', '1')]) assert.equal(parseNote(bad), null, JSON.stringify(bad));
  const notes = new Notes();
  assert.ok(notes.apply(0, place('maze', 0, 10))); assert.ok(notes.apply(0, pin('灯塔'))); assert.ok(notes.apply(0, place('balance', 1, 20)));
  assert.ok(notes.apply(0, place('maze', 200, 30, 0, '门朝海')));
  assert.deepEqual(notes.list().map((n) => [n.id, n.level, n.x]), [[2, undefined, 1], [3, 'balance', 20], [4, 'maze', 30]]);
  assert.ok(notes.apply(4, place('maze', 45, 40, 4)));
  assert.deepEqual(notes.list().filter((n) => n.level === 'maze'), [{ id: 4, env: 'island', x: 40, z: 0, text: '', level: 'maze', angle: 45 }]);
});

function setup() {
  const room = new Rooms().create(), log: ServerMsg[] = [];
  const ws = { readyState: 1, OPEN: 1, close() {}, send: (d: string) => log.push(JSON.parse(d)) } as unknown as WebSocket, id = room.join(ws, 'T', null)!;
  const send = (msg: unknown) => room.receive(id, ws, msg as ClientMsg);
  const you = () => { room.tick(0); room.tick(1); return (log.findLast((m) => m.t === 's') as Extract<ServerMsg, { t: 's' }>).you; };
  return { send, you, notes: () => (log.findLast((m) => m.t === 'notes') as Extract<ServerMsg, { t: 'notes' }> | undefined)?.notes };
}

test('房间里：进来就收到图钉，改动后大家马上收到；main 分支不理会', () => {
  const { send, notes } = setup();
  assert.deepEqual(notes(), DEV_TOOLS ? [] : undefined);
  send({ t: 'note', id: 0, note: pin('灯塔') });
  assert.deepEqual(notes(), DEV_TOOLS ? [pin('灯塔', 1, 2, 1)] : undefined);
  send({ t: 'note', id: 1, note: null });
  assert.deepEqual(notes(), DEV_TOOLS ? [] : undefined);
});

test('从地图传送：落在地面或屋里的地板上，出不了边界；乱填的不理会', { skip: !DEV_TOOLS && 'main 分支没有大地图' }, () => {
  const { send, you } = setup(), coast = environments.find((e) => e.id === 'coast')!, flat = environments.find((e) => e.id === 'levels')!;
  send({ t: 'goto', x: 20, z: 25 });
  let p = you();
  assert.ok(Math.hypot(p.x - 20, p.z - 25) < 2.5 && Math.abs(p.y - terrainHeight(p.x, p.z)) < 0.5, JSON.stringify(p));
  send({ t: 'goto', x: coast.x + 5000, z: 0 }); p = you();
  assert.ok(p.x - coast.x <= coast.edge, '夹在海岸能走的范围里');
  // 每一关里随便哪一点：不会落在屋顶上
  for (const l of levels) {
    const site = levelSite(l.id), top = Math.max(...l.solids.map((s) => s.y1));
    send({ t: 'goto', x: site.x, z: site.z + 4 }); p = you();
    assert.ok(p.y < top - 1 && p.y > GROUND - 0.5, `${l.id}：落在 ${p.y}，屋顶 ${top}`);
  }
  const before = you();
  for (const bad of [{ t: 'goto', x: NaN, z: 0 }, { t: 'goto', x: 'a', z: 0 }, { t: 'goto' }]) send(bad);
  assert.deepEqual([you().x, you().z], [before.x, before.z]);
  assert.ok(flat);
});

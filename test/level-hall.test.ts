import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { WebSocket } from 'ws';
import type { LiveProp } from '../server/props.ts';
import { Room } from '../server/room.ts';
import { levels } from '../shared/levels/index.ts';
import { LEVEL_IDS } from '../shared/levels/sites.ts';
import { pickLevel } from '../shared/player/interact.ts';
import { Btn, type Command, eyeHeight, type PlayerState } from '../shared/player/sim.ts';
import type { ServerMsg } from '../shared/protocol.ts';
import { inHall, LEVEL_BUTTONS } from '../shared/world/level-hall.ts';
import { GROUND, levelSite } from '../shared/world/terrain.ts';

function setup() {
  const room = new Room('TEST'), log: ServerMsg[] = [];
  const ws = { OPEN: 1, readyState: 1, close() {}, send: (d: string) => { log.push(JSON.parse(d)); } } as unknown as WebSocket;
  const id = room.join(ws, 'A', null)!, cmd: Omit<Command, 'seq'> = { buttons: 0, mx: 0, mz: 0, yaw: 0, pitch: 0 };
  const inner = room as unknown as { world: Map<number, PlayerState>; props: LiveProp[] }, s = inner.world.get(id)!;
  let seq = 0;
  const run = (seconds: number) => { for (let t = 0; t < seconds * 60; t++) { room.receive(id, ws, { t: 'c', c: [[++seq, cmd.buttons, cmd.mx, cmd.mz, cmd.yaw, cmd.pitch]] }); room.tick(); } };
  const go = (x: number, z: number) => {
    for (let t = 0; t < 600 && Math.hypot(x - s.x, z - s.z) > 0.15; t++) { cmd.yaw = Math.atan2(s.x - x, s.z - z); cmd.mz = 1; run(1 / 60); }
    cmd.mz = 0; run(0.3); return Math.hypot(x - s.x, z - s.z) < 0.4;
  };
  const look = (p: { x: number; y: number; z: number }) => { cmd.yaw = Math.atan2(s.x - p.x, s.z - p.z); cmd.pitch = Math.atan2(p.y - s.y - eyeHeight(s.h), Math.hypot(p.x - s.x, p.z - s.z)); };
  const tap = () => { cmd.buttons = Btn.Use; run(0.05); cmd.buttons = 0; run(0.1); };
  return { room, log, inner, id, s, cmd, run, go, look, tap };
}

test('关卡大厅：每一关一个按钮，顺序与关卡一致', () => {
  assert.deepEqual(levels.map((l) => l.id), LEVEL_IDS);
  assert.deepEqual(LEVEL_BUTTONS.map((b) => b.level), LEVEL_IDS);
  LEVEL_BUTTONS.slice(1).forEach((b, i) => assert.ok(b.x < LEVEL_BUTTONS[i].x, '面对按钮（朝 +Z）时，从左到右是 -X'));
});

test('关卡大厅：从广场走进去，点按钮传送到那一关门前；手里的东西留在大厅', () => {
  for (const [i, b] of LEVEL_BUTTONS.entries()) {
    const g = setup(), torch = g.inner.props.find((p) => p.spawn.kind === 'torch')!;
    assert.ok(g.go(0, 6) && g.go(0, 17) && g.go(b.x, b.z - 1), `走不到第 ${i + 1} 个按钮`); assert.ok(inHall(g.s));
    torch.holder = g.id; g.s.holding = -torch.id; g.run(0.2);
    g.look(b); g.tap(); const { x, z } = levelSite(b.level);
    assert.ok(Math.abs(g.s.x - x) < 2 && Math.abs(g.s.z - z + 6) < 2, `没到 ${b.level}：${g.s.x} ${g.s.z}`);
    assert.equal(g.s.holding, 0); assert.ok(inHall(torch));
    assert.deepEqual(g.log.filter((m) => m.t === 'warp'), [{ t: 'warp', level: i }]);
  }
});

test('关卡大厅：背对、太远、隔着墙都点不到；被抱着时按不了', () => {
  const b = LEVEL_BUTTONS[0], at = (z: number, yaw: number) => pickLevel({ x: b.x, y: GROUND + 0.1, z, h: 1.5 }, yaw, 0);
  assert.equal(at(b.z - 1, Math.PI), 0); assert.equal(at(b.z - 1, 0), -1); assert.equal(at(b.z - 2.2, Math.PI), -1); assert.equal(at(b.z + 1.2, 0), -1);
  const g = setup(); Object.assign(g.s, { x: b.x, y: GROUND + 0.1, z: b.z - 1, held: 99 });
  g.look(b); g.cmd.buttons = Btn.Use; g.run(1 / 60); assert.ok(!g.log.some((m) => m.t === 'warp'));
});

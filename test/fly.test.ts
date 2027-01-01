// 飞行（测试功能）：按 F 切换，人物自己飞起来。规则在 sim.ts，不需要浏览器。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defaultBindings, rebind } from '../client/src/player/bindings.ts';
import { Input } from '../client/src/player/input.ts';
import { DEV_TOOLS } from '../shared/flags.ts';
import { Btn, type Command, createState, stepPlayer, TICK } from '../shared/player/sim.ts';
import { unpackCommand } from '../shared/protocol.ts';
import { GROUND } from '../shared/world/terrain.ts';

function fly(seconds: number, cmd: Partial<Command>, p = Object.assign(createState(1), { x: 5, y: GROUND, z: 12 })) {
  for (let i = 0; i < seconds * TICK; i++) stepPlayer(p, { seq: i, buttons: Btn.Fly, mx: 0, mz: 0, yaw: 0, pitch: 0, ...cmd }, new Map());
  return p;
}
const near = (a: number, b: number, eps = 0.05) => assert.ok(Math.abs(a - b) < eps, `${a} ≉ ${b}`);

test('飞行：跳是升、蹲是降，松开悬停；朝视线方向飞，按住奔跑键更快', () => {
  const p = fly(1, { buttons: Btn.Fly | Btn.Jump });
  near(p.y, GROUND + 10, 0.3); assert.ok(!p.grounded);
  const high = p.y;
  fly(1, {}, p); near(p.y, high, 1e-6); // 悬停不掉
  fly(0.5, { buttons: Btn.Fly | Btn.Crouch }, p); near(p.y, high - 5, 0.3);
  const { y, z } = p;
  fly(1, { mz: 1, pitch: Math.PI / 6 }, p); // yaw 0 朝 -Z，仰 30°
  near(p.y - y, 5, 0.3); assert.ok(p.z < z - 5); near(Math.hypot(p.vx, p.vz), 10 * Math.cos(Math.PI / 6));
  fly(0.5, { mz: 1, buttons: Btn.Fly | Btn.Run }, p); near(Math.hypot(p.vx, p.vz), 30);
});

test('飞行：降到地面就站住，不会摔晕；半空停飞会掉下来', () => {
  const p = fly(1, { buttons: Btn.Fly | Btn.Jump });
  fly(2, { buttons: Btn.Fly | Btn.Crouch }, p);
  near(p.y, GROUND); assert.ok(p.grounded); assert.equal(p.daze, 0);
  fly(1, { buttons: Btn.Fly | Btn.Jump }, p);
  fly(3, { buttons: 0 }, p);
  near(p.y, GROUND); assert.ok(p.daze > 0, '从 10 米掉下来应该晕');
});

test('服务器只在开关打开时认飞行键', () => {
  assert.equal(unpackCommand([1, Btn.Fly | Btn.Jump, 0, 0, 0, 0])!.buttons, DEV_TOOLS ? Btn.Fly | Btn.Jump : Btn.Jump);
});

test('按 F 切换飞行；F 被玩家绑给别的动作时让给玩家', { skip: !DEV_TOOLS }, () => {
  const win = new EventTarget(), canvas = {};
  const doc = Object.assign(new EventTarget(), { pointerLockElement: canvas as unknown, exitPointerLock() {} });
  Object.assign(globalThis, { window: win, document: doc });
  const input = new Input(canvas as unknown as HTMLCanvasElement, () => {});
  input.enabled = true; doc.dispatchEvent(new Event('pointerlockchange'));
  const press = () => { for (const type of ['keydown', 'keyup']) win.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { code: 'KeyF', repeat: false })); };
  press(); assert.ok(input.sample().buttons & Btn.Fly);
  press(); assert.ok(!(input.sample().buttons & Btn.Fly));
  input.setBindings(rebind(defaultBindings(), 'jump', 0, 'KeyF'));
  press(); assert.equal(input.sample().buttons, Btn.Jump);
});

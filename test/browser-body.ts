// 人物外形：低头能看见脚和地面，各种姿势各截一张图。
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { launch } from './harness.ts';

const { open, play, view, idOf, walkTo, shot, run } = await launch(3972);

await run(async () => {
  const A = await open('阿岩');
  await A.click('#create'); await play(A);
  const code = await A.$eval('#room-code', (e) => e.textContent);
  const B = await open('小波', `?room=${code}`);
  await B.$eval('#colors input[value="5"]', (e) => (e as HTMLInputElement).click());
  await B.click('#join'); await play(B);
  const a = await idOf(A), b = await idOf(B);
  const look = (p: typeof A, pitch: number, yaw?: number) => p.evaluate(`__game.input.pitch = ${pitch}; ${yaw === undefined ? '' : `__game.input.yaw = ${yaw}`}`);
  /** 在屏幕中心一带取 9×9 个点，返回不属于自己身体的比例 */
  const clear = async (p: typeof A, id: number) => p.evaluate(`__game.clearView(${id})`) as Promise<number>;

  // 低头 80°
  await A.bringToFront();
  await look(A, -1.396); await sleep(400);
  for (const [pose, key] of [['stand', ''], ['crouch', 'ControlLeft'], ['sit', 'z']] as const) {
    if (key === 'z') await A.keyboard.press('z'); else if (key) await A.keyboard.down(key);
    await sleep(600);
    await shot(A, `25-look-down-${pose}`);
    const open = await clear(A, a);
    console.log(`低头 ${pose}：画面中央 ${(open * 100).toFixed(0)}% 是地面`);
    assert.ok(open > 0.7, `${pose} 低头时视野被身体挡住`);
    if (key === 'ControlLeft') await A.keyboard.up(key);
  }
  await A.keyboard.press('z');
  await look(A, -1.0); await A.keyboard.down('w'); await sleep(500); await shot(A, '26-look-down-walk'); await A.keyboard.up('w');

  // 从正面看另一个人的各种姿势
  await look(A, -0.15); await sleep(300);
  const at = await view(A, a);
  await walkTo(B, at.x, at.z, 1.7);
  const bv = await view(B, b), yaw = Math.atan2(-(at.x - bv.x), -(at.z - bv.z));
  await look(B, 0, yaw - 0.5); await look(A, -0.25, yaw + Math.PI);
  await sleep(500); await shot(A, '27-body-stand');
  await B.keyboard.down('ControlLeft'); await sleep(600); await shot(A, '28-body-crouch'); await B.keyboard.up('ControlLeft');
  await B.keyboard.press('z'); await sleep(600); await shot(A, '29-body-sit'); await B.keyboard.press('z');
  await B.keyboard.down('q'); await sleep(500); await shot(A, '30-body-raise');
  await B.mouse.down(); await sleep(500); await shot(A, '31-body-airplane'); await B.mouse.up(); await B.keyboard.up('q');

  // 侧面看走、跑、跳
  await A.evaluate(`__game.input.pitch = -0.1`);
  const follow = (on: boolean) => A.evaluate(`(() => { clearInterval(window.__follow); if (${on}) window.__follow = setInterval(() => { const g = __game, v = g.session.views, m = v.get(${a}), o = v.get(${b}); g.input.yaw = Math.atan2(m.x - o.x, m.z - o.z); }, 5); })()`);
  await follow(true);
  await look(B, 0, yaw + Math.PI / 2);
  await B.keyboard.down('w'); await sleep(450); await shot(A, '32-body-walk');
  await look(B, 0, yaw - Math.PI / 2); await B.keyboard.down('Shift'); await sleep(700); await shot(A, '33-body-run');
  await look(B, 0, yaw + Math.PI / 2); await sleep(400);
  await B.keyboard.down('Space'); await sleep(220); await shot(A, '34-body-jump'); await sleep(280); await shot(A, '35-body-fall');
  await B.keyboard.up('Space'); await B.keyboard.up('Shift'); await B.keyboard.up('w'); await sleep(400);
  await follow(false);
  await look(A, -1.396); await A.keyboard.down('w'); await A.keyboard.down('Shift'); await sleep(500); await shot(A, '36-look-down-run');
  await A.keyboard.up('Shift'); await A.keyboard.up('w');
});

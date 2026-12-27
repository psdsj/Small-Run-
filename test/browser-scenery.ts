// 进入每个环境走一段，并在固定机位截图到 test/shots/env-*.png，用来看场景美术。
// 可只看一个环境：node test/browser-scenery.ts valley
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { environments, terrainHeight } from '../shared/world/terrain.ts';
import { launch } from './harness.ts';

const only = process.argv[2];
const { open, play, view, idOf, shot, run } = await launch(3985, { env: { TIME_OF_DAY: '0.2' } });
/** [名称, x, z, 离地高度, 朝向, 俯仰, 时刻]，坐标相对环境中心 */
const VIEWS: Record<string, [string, number, number, number, number, number, number][]> = {
  island: [['plaza', 7, 14, 2.2, 0.5, -0.08, 0.2], ['shore', 40, 46, 2, -2.2, -0.1, 0.35], ['above', 60, 60, 22, 0.8, -0.3, 0.25]],
  mountain: [['meadow', 4, 96, 1.35, 0.12, 0.08, 0.2], ['lake', 0, 32, 1.35, 0.2, 0.05, 0.3], ['overlook', 86, -62, 1.35, 1.75, -0.12, 0.45], ['forest', -70, 40, 1.35, 0.6, 0.03, 0.2], ['dusk', 10, 40, 1.35, 0.9, 0.1, 0.6], ['night', 4, 60, 1.35, 0.2, 0.15, 0.8]],
  levels: [['row', 0, -14, 2, 3.14, -0.02, 0.2], ['above', -40, -30, 22, 3.9, -0.4, 0.25], ['night', 0, -14, 2, 3.14, 0, 0.8]],
  valley: [['meadow', 36, 112, 1.35, 0.2, 0.03, 0.2], ['river', -10, 12, 1.35, -0.35, -0.06, 0.3], ['stones', -24, -4, 1.35, -0.9, -0.12, 0.25], ['overlook', 26, -84, 1.35, 2.7, -0.2, 0.4], ['dusk', 24, 80, 1.35, 0.3, 0.06, 0.6]],
};

await run(async () => {
  const page = await open('摄影');
  await page.click('#create'); await play(page);
  const id = await idOf(page);
  page.setDefaultTimeout(8000);
  await page.evaluate('document.exitPointerLock()');
  for (const [index, e] of environments.entries()) {
    if (only && only !== e.id) continue;
    if (index) { // 从菜单里点进去
      await page.waitForSelector('#pause:not([hidden])');
      const t0 = Date.now();
      await page.$eval(`#places [data-env="${e.id}"]`, (b) => (b as HTMLElement).click());
      await page.waitForFunction(`Math.abs(__game.session.views.get(${id}).x - ${e.x}) < 200`, { timeout: 15_000 });
      await sleep(1200);
      const at = await view(page, id);
      assert.ok(Math.abs(at.y - terrainHeight(at.x, at.z)) < 0.4, `${e.name}：没站在地上 ${JSON.stringify(at)}`);
      if (!await page.evaluate('__game.input.active')) await page.click('#resume', { delay: 20 });
      await page.waitForFunction('__game.input.active', { timeout: 5000 });
      await page.keyboard.down('w'); await sleep(1500); await page.keyboard.up('w');
      const to = await view(page, id);
      assert.ok(Math.hypot(to.x - at.x, to.z - at.z) > 1.5, `${e.name}：走不动`);
      await page.keyboard.press('t'); await sleep(900);
      await shot(page, `env-${e.id}-player`);
      await page.keyboard.press('t');
      console.log(`${e.name}：进入并走动正常，${Date.now() - t0} ms`);
    }
    await sleep(800); // 等贴图和远处的树
    for (const [name, x, z, up, yaw, pitch, time] of VIEWS[e.id]) {
      const y = Math.max(0, terrainHeight(e.x + x, z)) + up;
      const url = await page.evaluate(`(() => {
        const g = __game, cam = g.camera.clone(); cam.position.set(${e.x + x}, ${y}, ${z}); cam.rotation.set(${pitch}, ${yaw}, 0, 'YXZ'); cam.updateMatrixWorld();
        g.setTime(${time}); g.follow({ x: ${e.x + x}, y: ${y}, z: ${z} }, cam); g.draw(g.scene, cam);
        return g.renderer.domElement.toDataURL('image/jpeg', 0.92);
      })()`) as string;
      writeFileSync(`test/shots/env-${e.id}-${name}.jpg`, Buffer.from(url.split(',')[1], 'base64'));
    }
    const info = await page.evaluate(`new Promise((ok) => { let n = 0; const t0 = performance.now(); (function f() { if (performance.now() - t0 > 1500) return ok({ fps: Math.round(n / 1.5), triangles: __game.renderer.info.render.triangles, calls: __game.renderer.info.render.calls, quality: __game.quality }); n++; requestAnimationFrame(f); })(); })`);
    console.log(e.name, JSON.stringify(info));
    await page.evaluate('document.exitPointerLock()'); await sleep(300);
  }
});

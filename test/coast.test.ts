// 海岸环境：码头岛、吊桥、深水水道、小岛、崖壁、礁石湾和石梯。这里只测场景本身能不能走、有没有挡死；
// 潮汐、谜题和关卡规则都还没做。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Btn, type Command, createState, type PlayerState, stepPlayer, TICK } from '../shared/player/sim.ts';
import { bridgeY, COAST, coastHeight } from '../shared/world/coast.ts';
import { solidsNear } from '../shared/world/map.ts';
import { probe } from '../shared/world/solid.ts';
import { environmentAt, environments, terrainHeight } from '../shared/world/terrain.ts';

const coast = environments.find((e) => e.id === 'coast')!;
const X = coast.x;
const W = (x: number, z: number) => terrainHeight(X + x, z);
const at = (x: number, z: number) => { const y = W(x, z); return Object.assign(createState(1), { x: X + x, y, z, airTop: y }); };
const step = (p: PlayerState, cmd: Partial<Command>) => stepPlayer(p, { seq: 0, buttons: 0, mx: 0, mz: 1, yaw: 0, pitch: 0, ...cmd }, new Map());
/** 朝海岸本地坐标 (x, z) 走，返回是否在限时内走到 */
function walk(p: PlayerState, x: number, z: number, seconds: number, buttons: number = Btn.Run) {
  for (let i = 0; i < seconds * TICK; i++) {
    if (Math.hypot(X + x - p.x, z - p.z) < 0.6) return true;
    step(p, { yaw: Math.atan2(p.x - (X + x), p.z - z), buttons });
  }
  return false;
}
const swimming = (p: PlayerState) => p.grounded && p.y < -0.85;

test('海岸在高程表里：码头、吊桥两头、小岛台面和岛心都是干的', () => {
  assert.equal(environmentAt(X).id, 'coast');
  assert.equal(terrainHeight(X, 0), W(0, 0));
  const [from, to, center] = [COAST.bridge.from, COAST.bridge.to, COAST.center.z];
  for (const [x, z] of [[0, -5], [COAST.start.x, COAST.start.z], [0, 8], [0, 12.5], [0, from - 0.5], [0, to + 0.5], [0, center], [0, center + 3]]) assert.ok(W(x, z) > 1.2, `${x},${z} 是 ${W(x, z)}`);
  assert.ok(coastHeight(0, 0) > 1.5);
  assert.ok(W(0, center) > 1.8, `岛心 ${W(0, center)}`);
});

test('吊桥下的水道深到游不动，两侧的深水也绕不过去', () => {
  const mid = (COAST.bridge.from + COAST.bridge.to) / 2;
  for (let z = COAST.bridge.from + 4; z <= COAST.bridge.to - 4; z += 2) for (const x of [-12, -6, 0, 6, 12]) assert.ok(W(x, z) < -5, `水道 ${x},${z} 只有 ${W(x, z)}`);
  // 试游：从桥下的水里朝小岛游、朝码头游，都动不了多少
  for (const toward of [0, Math.PI]) {
    const p = at(0, mid); p.y = -0.95; p.grounded = true;
    const z0 = p.z;
    for (let i = 0; i < 4 * TICK; i++) step(p, { yaw: toward, mz: 1, buttons: Btn.Run });
    assert.ok(Math.abs(p.z - z0) < 3, `在 ${toward ? '码' : '小岛'} 那头游动了 ${Math.abs(p.z - z0)}`);
  }
});

test('从码头走过吊桥到小岛，下桥不摔不落水', () => {
  const { from, to } = COAST.bridge, { z: c } = COAST.center, p = at(0, -5);
  p.daze = 0;
  // 沿桥中线每 7 米设一个落脚点，最后走上小岛岛心
  const route: [number, number][] = [[0, 8], [0, from - 0.5]];
  for (let z = from + 2; z < to; z += 7) route.push([0, z]);
  route.push([0, to + 0.6], [0, c]);
  const ys: number[] = [];
  for (const [x, z] of route) {
    assert.ok(walk(p, x, z, 20), `停在 ${(p.x - X).toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)}（去 ${x},${z}）`);
    ys.push(p.y);
  }
  // 全程在岸面或桥面上（不低于 1.3）
  for (const y of ys) assert.ok(y > 1.3 && Number.isFinite(y), `走过的位置高度 ${y}`);
  assert.ok(!p.daze, '下桥时摔晕了');
});

test('吊桥护栏挡得住人，一个人跑着跳也翻不过去', () => {
  const { half, fromY, from } = COAST.bridge;
  // 走在桥面上，从中间往侧面走：被护栏挡住，人停在桥面里（护栏外缘在 half + 0.12，人的半径 0.25）
  const p = at(0, from + 1.5); p.y = fromY + 0.1; p.grounded = true;
  walk(p, 3, from + 1.5, 4);
  assert.ok(p.x - X < half + 0.12, `不跳就翻出去了：x=${(p.x - X).toFixed(2)} y=${p.y.toFixed(2)}`); // 顶在护栏上，掉不下去
  assert.ok(p.y > fromY, `被挤到桥面下面：y=${p.y.toFixed(2)}`);
  // 边跑边跳也越不过护栏（护栏顶比桥面高 1.2，跳高约 1.03）。桥头、桥中和最陡的一段都试，两侧都试
  for (const t of [0.05, 0.25, 0.5, 0.9]) for (const side of [-1, 1]) {
    const z = from + (COAST.bridge.to - from) * t, q = at(0, z); q.y = bridgeY(z) + 0.1; q.grounded = true;
    walk(q, side * 3, z, 4, Btn.Run | Btn.Jump);
    assert.ok(Math.abs(q.x - X) < half + 0.12, `跳过了护栏：z=${z.toFixed(1)} x=${(q.x - X).toFixed(2)} y=${q.y.toFixed(2)}`);
  }
});

test('从小岛能走上西礁石、下石梯到水边平台，全程不摔', () => {
  const { stairs: s, ledge: l, center: c } = COAST, p = at(0, c.z);
  for (const [x, z] of [[-9, c.z + 3], [-16, c.z + 6], [s.x, s.z], [-15, s.z], [s.bottomX, s.z], [l.x, l.z]] as const)
    assert.ok(walk(p, x, z, 15), `停在 ${(p.x - X).toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)}（去 ${x},${z}）`);
  assert.ok(p.y < 0.4, `水边平台高 ${p.y.toFixed(2)}`);
  assert.ok(!p.daze, '石梯上摔晕了');
});

test('崖壁和礁石侧面太陡，跑跳都上不去', () => {
  const w = COAST.wall, z = w.z - 2;
  for (const [x, zz] of [[-6, z], [-2, z - 0.5], [4, z - 0.5], [8, z], [10, z - 0.5]]) {
    const p = at(x, zz), from = p.y;
    for (let i = 0; i < 3 * TICK; i++) step(p, { yaw: Math.PI, mz: 1, buttons: Btn.Run | (i % 20 < 10 ? Btn.Jump : 0) });
    assert.ok(p.y < from + 1.4, `崖壁 ${x},${zz} 爬高了 ${(p.y - from).toFixed(2)} m`);
  }
});

test('湾里的浅水能蹚，深的地方浮起来；水边平台在水面之上', () => {
  const { bay, ledge } = COAST, z = (bay.z0 + bay.z1) / 2;
  assert.ok(W(-9, z) < -0.5 && W(-9, z) > -1.5, `湾西 ${W(-9, z)}`);
  assert.ok(W(6, z) < -1.5 && W(6, z) > -4, `湾东 ${W(6, z)}`);
  assert.ok(W(ledge.x, ledge.z) > 0.05 && W(ledge.x, ledge.z) < 0.4);
  // 湾里浮着
  const p = at(0, z - 4); p.y = -0.95; p.grounded = true;
  assert.ok(swimming(p), '应当浮着');
});

test('出生点和岛心不卡住；海岸的石头都在海岸里', () => {
  const { stairs: s, ledge: l, center: c, bridge: b } = COAST;
  for (const [x, z] of [[COAST.start.x, COAST.start.z], [c.x, c.z], [0, c.z - 10], [s.x, s.z], [l.x, l.z]] as const)
    for (const o of solidsNear(X + x, z)) { const k = probe(o, X + x, z); assert.ok(k.dist > 0.3 || o.ground === 'floor' && k.top < W(x, z) + 0.3, `(${x},${z}) 被 ${o.kind} ${(o.x - X).toFixed(1)},${o.z.toFixed(1)} 挡住`); }
  for (const o of solidsNear(X, c.z)) assert.ok(environmentAt(o.x) === coast || environmentAt(o.x) === environments[0], `海岸的石块落到了 ${environmentAt(o.x).id}`);
  assert.ok(coast.edge > 0);
});
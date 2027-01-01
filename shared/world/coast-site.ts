// 海岸上的人造物：吊桥、码头上的小屋和两盏灯。和别的建筑一样是 Solid，碰撞和画面读同一份数据。
// 吊桥本体（桥面、护栏、桥头柱、所有装饰）交给 client/src/env/bridge.ts 画成写实风格，这里的 Solid 带 pass 标记，world.ts 不再画成纯色方块。
import { bridgeY, COAST } from './coast.ts';
import { environments } from './terrain.ts';
import { PALETTE, type Solid, solid } from './solid.ts';

const { white: WHITE, red: RED, yellow: YELLOW } = PALETTE, WOOD = '#a9814e', STONE = '#8a8880';

export const coastSolids: Solid[] = [];
const OX = environments.find((e) => e.id === 'coast')!.x; // 海岸环境在全世界里的位置，海岸自己的坐标都加这个偏移
const add = (...s: Parameters<typeof solid>) => { const [kind, x, z, ...rest] = s; coastSolids.push(solid(kind, x + OX, z, ...rest)); return coastSolids.at(-1)!; };

const b = COAST.bridge;
// ramp 的顶面在本地 +Z 端是 y0、-Z 端是 y1，所以不转。分成 segments 段直线坡拼出拱起的弧线：
// 每段顶面从 z0 到 z1 的值就是 bridgeY(z0)、bridgeY(z1)，和桥面的解析高度处处对齐（误差在 2 毫米以内）
for (let i = 0; i < b.segments; i++) {
  const z0 = b.from + (b.to - b.from) * i / b.segments, z1 = b.from + (b.to - b.from) * (i + 1) / b.segments;
  const s = add('ramp', b.x, (z0 + z1) / 2, bridgeY(z1), bridgeY(z0), b.half, (z1 - z0) / 2, WOOD);
  s.ground = 'floor'; s.pass = true;
}
// 桥两侧的护栏每段跟着桥面走，顶面比桥面高 b.rail（一个人跑着跳也翻不过去，见 coast.ts）。护栏要挡住整个人才行：
// 它的顶端要沿着桥面走，不能是斜板那样只有一端高——斜板的底端在另一端会低到桥面以下，
// 人站在桥面上会从护栏的斜顶下面直接穿过去。所以护栏是竖着的薄板，底端再往下伸到桥面以下 0.6。
// 每段比桥面切得细（8 倍，每段 25 厘米）：画出来的扶手是一整条光滑的弧（bridge.ts），碰撞的顶面取每小段两端的平均高度，和扶手相差不到 1 厘米。
for (const sx of [-1, 1]) {
  const rs = b.segments * 8;
  for (let i = 0; i < rs; i++) {
    const z0 = b.from + (b.to - b.from) * i / rs, z1 = b.from + (b.to - b.from) * (i + 1) / rs;
    const r = add('box', b.x + sx * (b.half + 0.06), (z0 + z1) / 2, Math.min(bridgeY(z0), bridgeY(z1)) - 0.6, (bridgeY(z0) + bridgeY(z1)) / 2 + b.rail, 0.06, (z1 - z0) / 2, WOOD);
    r.ground = 'floor'; r.rail = true; r.pass = true;
  }
  // 两端的桥头立柱：横截面和护栏一样宽，站在桥头的人可以从柱子边上挤过去
  for (const z of [b.from - 0.06, b.to + 0.06]) {
    const p = add('box', b.x + sx * (b.half + 0.06), z, bridgeY(z) - 1.5, bridgeY(z) + b.post, 0.12, 0.12, RED);
    p.ground = 'floor'; p.pass = true;
  }
}
// 桥头柱脚下的石座：只有 12 厘米高，能直接踩上去，和画出来的石头对得上（bridge.ts 的 abutments() 用同样的尺寸）。
// 内侧从桥面边缘往外 1 厘米起，不压到桥面上
for (const sx of [-1, 1]) for (const [z, top] of [[b.from - 0.1, b.fromY], [b.to + 0.1, b.toY]] as const) {
  const a = add('box', b.x + sx * (b.half + 0.28), z, top - 1.05, top + 0.12, 0.27, 0.475, STONE);
  a.ground = 'floor'; a.pass = true;
}
// 水道里衬着桥墩的石砌墩身：从海床砌到桥面下，画出来的桥墩在这里（bridge.ts 的 piers()），这里加碰撞让人在水里也绕不过去
for (const t of [0.28, 0.72]) {
  const zc = b.from + (b.to - b.from) * t;
  for (const sx of [-1, 1]) {
    const p = add('box', b.x + sx * (b.half + 1.0), zc, -6.0, bridgeY(zc) - 0.5, 0.75, 0.8, STONE);
    p.pass = true;
  }
}

// 码头岛上的小屋：正对吊桥入口，白色的墙、红色屋顶
const hut = { x: -5.5, z: 5.5, w: 2.6, d: 2.2, h: 2.6, y: 1.65 };
for (const [dx, dz, hx, hz] of [[0, -hut.d, hut.w, 0.12], [0, hut.d, hut.w, 0.12], [-hut.w, 0, 0.12, hut.d], [hut.w, 0, 0.12, hut.d]] as const)
  add('box', hut.x + dx, hut.z + dz, hut.y - 0.5, hut.y + hut.h, hx, hz, WHITE).ground = 'floor';
add('box', hut.x, hut.z, hut.y - 0.5, hut.y + 0.12, hut.w, hut.d, '#8d7a66').ground = 'floor';
add('box', hut.x, hut.z, hut.y + hut.h, hut.y + hut.h + 0.25, hut.w + 0.35, hut.d + 0.35, RED);
// 屋顶上再压一层，像坡屋顶的简化
add('box', hut.x, hut.z, hut.y + hut.h + 0.25, hut.y + hut.h + 0.55, hut.w * 0.6, hut.d * 0.6, RED);

// 小屋窗下的一条木台子，以后放东西
add('box', hut.x + 3.6, hut.z + 1.2, hut.y - 0.5, hut.y + 0.85, 1.0, 0.5, WOOD).ground = 'floor';

// 码头岛两端各立一根灯杆，顶上一个小灯罩
for (const [x, z] of [[3.4, 8.6], [-3.4, 12.2]] as const) {
  add('cyl', x, z, 1.2, 4.4, 0.07, 0.07, '#3a4048');
  add('cyl', x, z, 4.4, 4.75, 0.22, 0.22, YELLOW);
}

// 小岛岛心：先摆一个示意用的矮方块，表示以后的答案槽（真正的东西等谜题定了再做）；摆在岛心旁边，不堵住正中间
const c = COAST.center;
add('box', c.x + 2.4, c.z, 2.1 - 0.5, 2.1 + 0.85, 1.2, 0.6, WOOD).ground = 'floor';
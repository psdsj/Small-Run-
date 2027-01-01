// 树与岩石的分布。固定种子，两端一致：改动这里任何一次 rnd() 调用，都会让之后的所有树石换位置。
// 关卡都在专门的场地上（shared/levels/sites.ts），那里没有树石。小岛半径 28 米以内也没有；别处要放东西，得在这里留出空地。
import { type Solid, solid } from './solid.ts';
import { COAST } from './coast.ts';
import { environmentAt, environments, noise, terrainHeight } from './terrain.ts';

const ROCK = '#a9a29a', TRUNK = '#7a5a44';

export function scatterNature(): Solid[] {
  const solids: Solid[] = [];
  const add = (...args: Parameters<typeof solid>) => { const s = solid(...args); solids.push(s); return s; };

  let seed = 20261;
  const rnd = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = 0; i < 150; i++) {
    const a = rnd() * Math.PI * 2, r = 28 + rnd() * 34, x = Math.cos(a) * r, z = Math.sin(a) * r;
    const size = rnd(), rock = rnd() < 0.25, y = terrainHeight(x, z);
    if (y < 0.6 || Math.hypot(x + 30, z + 32) < 9 || Math.abs(x) >= 1000) continue; // 只会落在小岛周围，不会跑到别的环境里
    if (rock) add('cyl', x, z, y - 1, y + 0.4 + size * 1.3, 0.7 + size * 1.4, 0.7 + size * 1.4, ROCK).rock = true;
    else add('cyl', x, z, y - 0.5, y + 2.2 + size * 2, 0.16 + size * 0.12, 0.16 + size * 0.12, TRUNK).tree = noise(x / 18, z / 18) > 0.5 ? 'fir' : 'leafy';
  }

  // 海岸：只有礁石和岩石，没有树。避开走的地方：码头岛中央、吊桥两头、小岛台面、石梯和崖壁。范围跟着 COAST 的布局走
  const coast = environments.find((e) => e.id === 'coast')!;
  const b = COAST.bridge, stair = COAST.stairs;
  const open = (x: number, z: number) => Math.hypot(x, z) < 6 || (Math.abs(x) < 4.5 && z > 4 && z < b.to + 3.5)
    || Math.hypot(x, z - COAST.center.z) < 6.5 || (x > stair.x - 2.5 && x < stair.bottomX + 2.5 && z > stair.z - 2 && z < stair.z + 2);
  let rnd2 = 7341;
  const r2 = () => { rnd2 = (rnd2 + 0x6d2b79f5) | 0; let t = Math.imul(rnd2 ^ (rnd2 >>> 15), 1 | rnd2); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  for (let i = 0; i < 260; i++) {
    const x = (r2() * 2 - 1) * 90, z = (r2() * 2 - 1) * 60 + 20, size = r2(), y = coast.grid.at(x, z);
    if (y < -0.5 || y > 6 || open(x, z) || environmentAt(coast.x + x) !== coast) continue; // 别的环境那一侧不要
    const slope = Math.hypot(coast.grid.at(x + 1, z) - coast.grid.at(x - 1, z), coast.grid.at(x, z + 1) - coast.grid.at(x, z - 1)) / 2;
    if (slope > 0.5 && y < 2) continue; // 平缓的岸上用不着大石头
    const r = 0.35 + size * size * 1.3;
    if (solids.some((s) => Math.hypot(s.x - (coast.x + x), s.z - z) < r + s.hx + 0.6)) continue;
    add('cyl', coast.x + x, z, y - 1.2, y + r * (0.5 + 0.45 * r2()), r, r, ROCK).rock = true;
  }
  return solids;
}

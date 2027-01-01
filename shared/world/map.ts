// 整个世界：把小岛、各关卡和自然景物汇总起来，并提供碰撞、视线、隔音等查询。
// 加关卡不用改这里，见 shared/levels/index.ts。
import { levels } from '../levels/index.ts';
import { type Hatch, inZone, type PuzzleRoom, type Rivet, type Turnstile } from '../levels/level.ts';
import { coastSolids } from './coast-site.ts';
import { islandProps, islandSolids } from './island.ts';
import { scatterNature } from './nature.ts';
import type { PropSpawn } from './props.ts';
import { probe, type Solid, solid } from './solid.ts';
import { terrainHeight } from './terrain.ts';

export const solids: Solid[] = [...islandSolids, ...coastSolids, ...levels.flatMap((l) => l.solids), ...scatterNature()];

/** 全部物品。线上用序号（从 1 开始）指代它们，所以两端的顺序必须一致。 */
export const propSpawns: PropSpawn[] = [...islandProps, ...levels.flatMap((l) => l.props)];

export const turnstiles: Turnstile[] = levels.flatMap((l) => l.turnstiles);
/** 转门占据的空间：人和物品都走不过去，也不能隔着它伸手抓东西。顺序与 turnstiles 相同 */
export const gates: Solid[] = turnstiles.map((t) => solid('box', t.x, t.z, t.y - 0.5, t.top, t.hx, t.hz, ''));

/** 全部升降门和铆钉。线上用序号指代 */
export const hatches: Hatch[] = levels.flatMap((l) => l.hatches ?? []);
export const rivets: Rivet[] = levels.flatMap((l) => l.rivets ?? []);
const hatchPanels = hatches.map((h) => solid('box', h.x, h.z, h.y - 0.5, h.top, h.hx, h.hz, ''));

/** 全部会倾斜的板。线上用序号指代 */
export const boards: Solid[] = levels.flatMap((l) => l.boards ?? []);
/** size：正用着 Solid.sizes 里的第几种规格 */
export interface Tilt { gx: number; gz: number; size: number }

const darkZones = levels.flatMap((l) => l.dark ?? []);
/** 是否在没有光源的区域里 */
export const inDark = (x: number, y: number, z: number) => darkZones.some((d) => inZone(d, x, y, z));

// ---------- 解谜房的门 ----------
/** 全部解谜房。线上用序号指代 */
export const puzzleRooms: PuzzleRoom[] = levels.flatMap((l) => l.puzzleRooms);
const panels = puzzleRooms.map((r) => r.doors.map((d) => solid('box', d.x, d.z, d.y - 0.5, d.top, d.hx, d.hz, '')));

/** 一个游戏房间里哪些解谜房关着门，以及升降门、倾斜的板的状态。服务器上每个游戏房间各有一份。 */
export class DoorState {
  private shut = new Set<number>();
  private raised = new Set<number>(); // 开着的升降门
  /** 此刻挡路的门：转门、关着的推拉门和升降门 */
  gates: Solid[] = [...gates, ...hatchPanels];
  readonly tilts: Tilt[] = boards.map(() => ({ gx: 0, gz: 0, size: 0 }));
  isShut(i: number) { return this.shut.has(i); }
  get list() { return [...this.shut]; }
  set(i: number, shut: boolean) {
    if (shut) this.shut.add(i); else this.shut.delete(i);
    this.refresh();
  }
  isOpen(hatch: number) { return this.raised.has(hatch); }
  get openHatches() { return [...this.raised]; }
  setHatch(hatch: number, open: boolean) {
    if (open) this.raised.add(hatch); else this.raised.delete(hatch);
    this.refresh();
  }
  /** 改变第 i 块板的倾斜和规格。只能对正在使用的那一份（见 useDoors）调用 */
  setTilt(i: number, gx: number, gz: number, size: number) { this.tilts[i] = { gx, gz, size }; this.applyTilts(); }
  /** 板在碰撞网格里只有一份，换到这个游戏房间时要把倾斜和规格写进去 */
  applyTilts() {
    boards.forEach((b, i) => {
      const { gx, gz, size } = this.tilts[i], { fixed = [], around = [] } = b.tilt!;
      for (const s of [b, ...fixed, ...around]) if (s.sizes) Object.assign(s, s.sizes[size]);
      for (const s of [b, ...fixed]) {
        const t = s.tilt!;
        t.x = b.x; t.z = b.z;
        const mid = gx * (s.x - t.x) + gz * (s.z - t.z), rise = Math.abs(gx) * s.hx + Math.abs(gz) * s.hz;
        t.gx = gx; t.gz = gz; s.y0 = t.bottom + mid - rise; s.y1 = t.top + mid + rise;
      }
    });
  }
  private refresh() { this.gates = [...gates, ...this.list.flatMap((n) => panels[n]), ...hatchPanels.filter((_, i) => !this.raised.has(i))]; }
}
let current = new DoorState();
/**
 * 之后的碰撞、抓取和隔音查询都按这一份门和板的状态来算。
 * 服务器同时有多个游戏房间，处理每一个之前都要先调用；一个 tick 内不会切到别的房间，所以不用逐层传参。
 */
export const useDoors = (doors: DoorState) => { current = doors; doors.applyTilts(); };
export const shutGates = () => current.gates;

const rooms = [...levels.flatMap((l) => l.rooms.map((zone) => ({ zone, door: -1 }))), ...puzzleRooms.flatMap((r, door) => r.rooms.map((zone) => ({ zone, door })))];
/** 所在的隔音房间的编号，0 = 不隔音（室外，或门开着的解谜房）。不同的编号之间声音完全不通。 */
export const roomAt = (x: number, y: number, z: number) => rooms.findIndex((r) => (r.door < 0 || current.isShut(r.door)) && inZone(r.zone, x, y, z)) + 1;

/** 同上，但针对对讲机的信号：关门后仍放行对讲机的解谜房算作 0 */
export const radioRoomAt = (x: number, y: number, z: number) => { const i = roomAt(x, y, z), door = i ? rooms[i - 1].door : -1; return door >= 0 && !puzzleRooms[door].blocksRadio ? 0 : i; };

const walls = levels.flatMap((l) => l.walls);
/** 线段是否穿过关卡的墙、玻璃或关着的门（精确求交，薄玻璃也不会漏）。 */
export function wallBetween(ax: number, ay: number, az: number, bx: number, by: number, bz: number) {
  const crosses = (s: Solid) => {
    let t0 = 0, t1 = 1;
    for (const [a, b, lo, hi] of [[ax, bx, s.x - s.hx, s.x + s.hx], [ay, by, s.y0, s.y1], [az, bz, s.z - s.hz, s.z + s.hz]]) {
      const d = b - a;
      if (Math.abs(d) < 1e-9) { if (a < lo || a > hi) return false; continue; }
      const p = (lo - a) / d, q = (hi - a) / d;
      t0 = Math.max(t0, Math.min(p, q)); t1 = Math.min(t1, Math.max(p, q));
    }
    return t0 < t1;
  };
  return walls.some(crosses) || current.gates.some(crosses);
}

// 粗筛网格
const BUCKET = 8, buckets = new Map<number, Solid[]>(), key = (i: number, j: number) => i * 1000 + j;
// 有几种规格的，把每种规格占的格子都登记上
for (const s of solids) for (const { x, z, hx, hz } of s.sizes ?? [s]) {
  const ex = Math.abs(s.cos) * hx + Math.abs(s.sin) * hz + 1, ez = Math.abs(s.sin) * hx + Math.abs(s.cos) * hz + 1;
  for (let i = Math.floor((x - ex) / BUCKET); i <= Math.floor((x + ex) / BUCKET); i++)
    for (let j = Math.floor((z - ez) / BUCKET); j <= Math.floor((z + ez) / BUCKET); j++) {
      const k = key(i, j), b = buckets.get(k);
      if (b) { if (!b.includes(s)) b.push(s); } else buckets.set(k, [s]);
    }
}
const EMPTY: Solid[] = [];
export const solidsNear = (x: number, z: number) => buckets.get(key(Math.floor(x / BUCKET), Math.floor(z / BUCKET))) ?? EMPTY;

/** 两点之间是否隔着障碍物。 */
export function sightBlocked(ax: number, ay: number, az: number, bx: number, by: number, bz: number) {
  const n = Math.ceil(Math.hypot(bx - ax, by - ay, bz - az) / 0.25);
  for (let i = 1; i < n; i++) {
    const x = ax + (bx - ax) * i / n, y = ay + (by - ay) * i / n, z = az + (bz - az) * i / n;
    if (y < terrainHeight(x, z)) return true;
    for (const s of solidsNear(x, z)) if (!s.tree && y > s.y0 && y < s.y1) { const c = probe(s, x, z); if (c.dist < 0 && y < c.top) return true; }
  }
  return false;
}

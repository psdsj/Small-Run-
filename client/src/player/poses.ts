// 人物动作：把速度、相位等换算成全身各关节的位置。纯函数，不涉及渲染。
// 周期、幅度、姿势 [原版]：量自 Big Walk 的人物动作；曲线本身用公式和少量关键点重新写成。
// 单位厘米，x 右、y 上、z 前，原点在脚底中心。

import { DAZE_TIME as DAZE } from '../../../shared/player/sim.ts';

/** 各关节在姿势数组里的起始下标。ELBOW/KNEE 是四肢曲线的控制点，不是曲线上的点。成对的左在前、右在后。 */
export const HEAD = 0, CHEST = 3, PELVIS = 6, HAND = [9, 12], ELBOW = [15, 18], FOOT = [21, 24], KNEE = [27, 30], TOE = [33, 34], SPLAY = [35, 36], ROLL = 37;
const SIZE = 38;
export type Pose = number[];
type V = readonly number[];

const TAU = Math.PI * 2, DEG = Math.PI / 180;
const clamp = (x: number, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const smooth = (x: number) => { const k = clamp(x); return k * k * (3 - 2 * k); };
const mod = (x: number) => x - Math.floor(x);

export const blend = (a: Pose, b: Pose, k: number): Pose => (k <= 0 ? a : k >= 1 ? b : a.map((x, i) => lerp(x, b[i], k)));

interface Shape { head: V; chest: V; pelvis: V; hand: V; elbow: V; foot: V; knee: V; toe?: number; splay?: number; roll?: number; handL?: V; elbowL?: V; footL?: V; kneeL?: V; toeL?: number }
/** 四肢默认左右对称，写的是右侧；带 L 的单独指定左侧（x 按实际正负写）。 */
function shape(s: Shape): Pose {
  const flip = (p: V) => [-p[0], p[1], p[2]], { toe = 0, splay = 0 } = s;
  return [...s.head, ...s.chest, ...s.pelvis, ...(s.handL ?? flip(s.hand)), ...s.hand, ...(s.elbowL ?? flip(s.elbow)), ...s.elbow,
    ...(s.footL ?? flip(s.foot)), ...s.foot, ...(s.kneeL ?? flip(s.knee)), ...s.knee, s.toeL ?? toe, toe, -splay, splay, s.roll ?? 0];
}

/** 按时间取关键点之间的值；keys 每项是 [时刻, ...数值] */
export function track(keys: readonly V[], t: number): number[] {
  let i = 0;
  while (i < keys.length - 2 && t > keys[i + 1][0]) i++;
  const a = keys[i], b = keys[i + 1], k = smooth((t - a[0]) / (b[0] - a[0]));
  return a.slice(1).map((x, n) => lerp(x, b[n + 1], k));
}

/** 站着：边左右晃边上下颠，膝盖随之外撇。phase 以 IDLE 秒为一圈；calm：站久了幅度变小；steady：头上有人，不颠 */
export const IDLE = 1.333;
export function idle(phase: number, calm = 0, steady = 0): Pose {
  const sway = Math.cos(phase * TAU), dip = (1 - Math.cos(phase * TAU * 2)) / 2 * lerp(1, 0.43, calm) * (1 - steady), side = sway * (1 - 0.6 * calm) * (1 - steady);
  return shape({
    head: [2.5 * side, 133.5 - 7 * dip, 4 * dip], chest: [side, 105 - 7 * dip, 0], pelvis: [0, 70 - 7 * dip, 0], roll: 2 * side,
    hand: [35, 67, 0], elbow: [35, 95, 0], foot: [8, 0, 0], knee: [8 + 13 * dip, 31 - 6 * dip, 8 + 24 * dip], splay: 17 + 4 * dip,
  });
}

export const CROUCH_IDLE = 0.667;
export function crouchIdle(phase: number, steady = 0): Pose {
  const up = -2.5 * Math.cos(phase * TAU) * (1 - steady) + 2.5 * steady;
  return shape({
    head: [0, 96.5 + up, 17], chest: [0, 71.5 + up, 3], pelvis: [0, 36.5 + up, -1],
    hand: [35, 40, -8], elbow: [29, 67, -29], foot: [17, 0, 0], knee: [41, 58, 64], splay: 17,
  });
}

/** 走跑的参数。fx、fz：相对身体的行进方向（单位向量，fz 向前）；crouch 0–1 */
interface Gait { speed: number; fx: number; fz: number; crouch: number }
/** 走完一个循环（左右各一步）要几秒 */
export function period({ speed, fx, fz, crouch }: Gait) {
  const run = clamp((speed - 2) / 1.5), up = lerp(lerp(0.541, 0.556, Math.abs(fx)), 0.4 - 0.067 * Math.abs(fx) - 0.043 * clamp(-fz), run);
  return lerp(up, lerp(0.5, 0.4, clamp((speed - 1) / 1.5)), crouch);
}

/** 一只脚沿行进方向的轨迹。着地期间匀速后退，正好抵消身体前进，所以脚不打滑。 */
function step(g: Gait, p: number) {
  const run = clamp((g.speed - 2) / 1.5), duty = lerp(lerp(0.625, 0.375, run), lerp(0.6, 0.55, clamp((g.speed - 1) / 1.5)), g.crouch);
  const reach = g.speed * 100 * period(g) * duty / 2, much = clamp(g.speed / 1.2), ahead = clamp(g.fz);
  if (p < duty) {
    const toe = p < 0.09 ? 21 * (1 - p / 0.09) : -14 * smooth((p - duty + 0.08) / 0.08);
    return { along: reach * (1 - 2 * p / duty), lift: 0, toe: toe * much * ahead, air: 0 };
  }
  const u = (p - duty) / (1 - duty), air = Math.sin(Math.PI * u);
  const toe = track([[0, -14], [0.3, -52], [0.7, -10], [1, 21]], u)[0];
  return { along: reach * (2 * lerp(1 - (1 - u) ** 1.6, smooth(u), run) - 1), lift: 15 * air ** 0.6 * much, toe: toe * much * ahead, air };
}

/** 走、跑、蹲走，任意方向。phase 以 period() 为一圈，0 时左脚着地；free：两手空着，跑起来会缩在胸前 */
export function walk(g: Gait, phase: number, free: boolean, steady = 0): Pose {
  const { speed, fx, fz, crouch } = g, run = clamp((speed - 2) / 1.5), side = smooth((Math.abs(fx) - 0.7) / 0.3), ahead = clamp(fz * 1.42), back = clamp(-fz * 1.42); // 斜走时上身与直走相同
  const lean = clamp(speed / 2), beat = lerp(Math.cos(phase * TAU * 2), 1, steady), gallop = lerp(Math.cos(phase * TAU), 1, steady);
  // 上身
  const low = lerp(lerp(lerp(3.5, -3.5, side), 3, run) * beat * lerp(1, -0.55, back * (1 - run)), 7 * gallop, side * run), y = lerp(lerp(65.5 + 2.3 * back, 69, run), lerp(71, 63, run), side) + low;
  const sway = -1.5 * Math.sin(phase * TAU) * run * (1 - side) * (1 - steady);
  const chestZ = lean * (side + ahead * lerp(4.5, free ? 0.5 : 7, run) - back * lerp(3, 9, run)), headZ = lean * (7 * side * (1 - run) + ahead * lerp(14.5, free ? -3 : 19, run) - back * lerp(3, 11, run));
  const shift = lean * lerp(0.35 * fx, Math.sign(fx), side), tuck = run * ahead * (free ? 1 : 0) * (1 - side);
  const head = [sway + 9 * shift, y + 62.5 - 1.5 * lean, headZ], chest = [sway + 8 * shift, y + 34.5, chestZ], pelvis = [sway + 6.5 * lean * Math.sign(fx) * side * (1 - run), y, 2 * run * (ahead - back)];
  const rest = [35, lerp(69, 76.5, Math.max(side, back)), 5 * ahead * (1 - run)], swing = free ? 0 : -10 * run * ahead;
  const stand = shape({ head, chest, pelvis, roll: 3 * shift, hand: [rest[0], rest[1], rest[2] + swing], elbow: [35, rest[1] + 28, 3 * ahead - 9 * back], foot: [8, 0, 0], knee: [8, 36, 20] });
  // 蹲着走时整个人前倾，臀部后撅
  const fast = clamp((speed - 1) / 1.5), hop = lerp(0.5, 4, fast) * (beat - 1);
  const squat = shape({
    head: [2 * shift, 98.5 + hop, 21 - 6 * back], chest: [shift, 79 + hop, -1 - 3 * back], pelvis: [2 * shift, 47 + hop, -17],
    hand: [30, 54, -16], elbow: [20, 84, -36], foot: [9, 0, 0], knee: [18, 49, 46],
  });
  const pose = blend(stand, squat, crouch);
  const turn = 45 * 2 * fx * fz; // 斜着走时脚尖朝行进的方向，横着走时仍朝前
  for (const i of [0, 1]) {
    const s = i ? 1 : -1, own = mod(phase + i * 0.5), { along, lift, toe, air } = step(g, own), middle = lerp(-3 * (1 - run), lerp(-6, -14, fast), crouch);
    const f = FOOT[i], k = KNEE[i], lead = s * fx > 0 ? -1 : 1; // 横走时两脚一前一后错开，不会相撞
    const x = lerp(8, 9, crouch) * s + fx * along, z = middle * fz + fz * along + lead * Math.abs(fx) * side * (4 + 10 * air);
    // 脚绕脚踝转，抬高一点免得脚尖或脚跟插进地里
    pose[f] = x; pose[f + 1] = lift + (toe < 0 ? 13 : 8) * Math.abs(Math.sin(toe * DEG)) * (1 - clamp(lift / 10)); pose[f + 2] = z;
    pose[TOE[i]] = toe; pose[SPLAY[i]] = turn;
    pose[k] = lerp(8 * s + (x - 8 * s) * 0.5, 18 * s, crouch);
    pose[k + 1] = lerp(lerp(36 + 0.9 * lift, 36 + 0.15 * z, run), 47 + 0.2 * lift, crouch);
    pose[k + 2] = lerp(lerp(13 + 16 * side + 0.45 * z + lift, 29 + 0.25 * z + 0.15 * lift, run), 46 + 0.5 * (z - middle), crouch);
    if (tuck) { // 空手跑：两手缩在胸前一上一下
      const alt = Math.cos(phase * TAU) * -s, bob = Math.cos(phase * TAU * 2);
      const hand = [s * (11.5 + 2 * alt), 101.5 + 4.5 * bob - 2.5 * alt, 17], elbow = [s * 32, 75.5 + 4.5 * alt, -39 - 8 * alt];
      const up = tuck * (1 - crouch);
      for (let n = 0; n < 3; n++) { pose[HAND[i] + n] = lerp(pose[HAND[i] + n], hand[n], up); pose[ELBOW[i] + n] = lerp(pose[ELBOW[i] + n], elbow[n], up); }
    }
  }
  return pose;
}

/** 坐：盘腿；dangle：前面是空的，两腿垂下去轮流晃 */
export function sitting(t: number, dangle: number): Pose {
  const sway = Math.sin(t / 1.38 * TAU), breath = Math.sin(t / 0.82 * TAU) * 0.4;
  const crossed = shape({
    head: [0, 85 + breath, 12], chest: [0, 58, 2.5], pelvis: [0, 23, 0], hand: [39, 6, -5], elbow: [33, 46, -26],
    footL: [22, 3, 19], foot: [-22, 3, 26], kneeL: [-65, 57, 75], knee: [65, 57, 75],
  });
  if (!dangle) return crossed;
  const hang = shape({
    head: [2.5 * sway, 85, 11], chest: [sway, 58, 2], pelvis: [0, 23, 0], roll: 3 * sway, hand: [39, 6, -5], elbow: [29, 41, -19],
    footL: [-9, -29, 29 + 6 * sway], foot: [11, -29, 29 - 6 * sway], kneeL: [-13, 11 + 4 * sway, 50], knee: [13, 11 - 4 * sway, 50], toeL: -38 + 24 * sway, toe: -38 - 24 * sway,
  });
  return blend(crossed, hang, dangle);
}

/** 腾空：vy 米/秒，上升时一腿抬起、两臂后摆，下落时张开；danger：摔下去会晕，手脚乱蹬 */
export function airborne(t: number, vy: number, crouch: number, danger: number): Pose {
  const flap = Math.sin(t / 0.75 * TAU), fall = smooth((1 - vy) / 3);
  const rise = shape({
    head: [0, 132, -4], chest: [0, 105, 4], pelvis: [0, 70, 0], hand: [39.5, 74 + 2 * flap, -31], elbow: [24, 104, -26],
    footL: [-10, 17.5, 23], foot: [8, 1, -26], kneeL: [-17, 68, 64], knee: [27, 25, 31], toeL: -47, toe: -43,
  });
  const drop = shape({
    head: [0, 131, 12], chest: [0, 105, 0], pelvis: [0, 70, 0], hand: [36.5 + flap, 97, 0], elbow: [37, 122, -18],
    footL: [-9.5 + flap, 16.5, 13], foot: [9.5, 6 + flap, -13], kneeL: [-30, 70, 62], knee: [27, 57, 58], toeL: -18, toe: -33, splay: 14,
  });
  const tucked = shape({
    head: [0, 99, 13], chest: [0, 73, 0], pelvis: [0, 38, 0], hand: [17, 36 + flap, 38], elbow: [58, 46, 18],
    footL: [-8, 12 + 8 * fall, 25], foot: [8, lerp(0, 20, fall), lerp(-7, 24, fall)], kneeL: [-15, 88, 74], knee: [15, lerp(56, 88, fall), lerp(53, 74, fall)], toeL: -50, toe: -40, splay: 10,
  });
  let pose = blend(blend(rise, drop, fall), tucked, crouch);
  if (danger > 0) {
    const a = t / 0.545 * TAU, wide = Math.sin(a / 2);
    const paddle = (s: number, o: number) => [s * (24 + 11 * Math.cos(a + o)), 125 + 19 * Math.sin(a + o), 30 - 8 * Math.sin(a + o)];
    const pedal = (s: number, o: number) => [s * 9, 18 + 10 * Math.sin(a + o), 14 + 17 * Math.cos(a + o)];
    const flail = shape({
      head: [3 * wide, 131, 9], chest: [3 * wide, 104, -1], pelvis: [0, 70, -7], roll: -5 * wide,
      handL: paddle(-1, 0), hand: paddle(1, Math.PI), elbow: [39, 106, -12], footL: pedal(-1, 0), foot: pedal(1, Math.PI),
      kneeL: [-21, 54 + 4 * Math.sin(a), 53], knee: [21, 50 - 4 * Math.sin(a), 50], toeL: -44 + 16 * Math.cos(a), toe: -44 - 16 * Math.cos(a), splay: 17,
    });
    pose = blend(pose, flail, danger);
  }
  return pose;
}

/** 游泳：头在水面上下起伏、左右晃，手脚乱刨 */
export function swimming(t: number, steady: number): Pose {
  const a = t / 0.83 * TAU, live = 1 - steady, bob = -13 * Math.cos(a) * live, sway = Math.sin(t / 1.66 * TAU) * live;
  const paddle = (s: number, o: number) => { const b = t / 0.553 * TAU + o; return [s * (41 - 14 * Math.sin(b)), 108 + 32 * Math.cos(b), 17 + 20 * Math.sin(b)]; };
  const kick = (s: number, o: number) => [s * 9, 17 - 19 * Math.cos(a + o), -10 - 18 * Math.sin(a + o)];
  const body = 73 + bob;
  return shape({
    head: [18 * sway, body + 60.5, -6.5], chest: [10 * sway, body + 33, -8.5], pelvis: [0, body, 0], roll: 18 * sway,
    handL: paddle(-1, 0), hand: paddle(1, Math.PI), elbowL: [-36, 118 + bob, -18], elbow: [36, 118 + bob, -18],
    footL: kick(-1, 0), foot: kick(1, Math.PI), kneeL: [-15, 25 + bob, 24], knee: [15, 25 + bob, 24], toe: -38,
  });
}

/** 被人举在头顶：张开双臂找平衡，并向与移动相反的方向倒。vx、vz：相对身体的速度 */
export function carried(t: number, vx: number, vz: number, seated: number): Pose {
  const w = 3 * Math.sin(t * 1.26) + 2 * Math.sin(t * 2.9 + 1), z = 2 * Math.sin(t * 1.9);
  const still = shape({
    head: [w, 131.5, z], chest: [w * 0.3, 102.5, z * 0.7], pelvis: [-w * 0.5, 68, 0], roll: w,
    handL: [-54.5, 91 + w, 2 + z], hand: [54.5, 91 - w, 2 + z], elbow: [32, 100, -13], foot: [8, 0, 0], knee: [8, 31, 9], splay: 17,
  });
  const onward = shape({ head: [0, 124, 0], chest: [0, 100, -15], pelvis: [0, 68, -29], hand: [54, 93 + z, 15], elbow: [31, 110, -31], foot: [8, 0, 0], knee: [24, 49, 37], splay: 17 });
  const backward = shape({ head: [0, 136, 46], chest: [0, 115, 27], pelvis: [0, 82, 15], hand: [54, 104 + z, -2], elbow: [30, 147, -18], foot: [8, 0, 0], knee: [31, 30, 81], splay: 17 });
  const speed = Math.hypot(vx, vz), s = -Math.sign(vx) || 1; // 向右走就往左倒
  const inner = [s * 49, 92 + z, 14], outer = [-s * 47, 76, -17], hip = 25 * s;
  const sideways = shape({
    head: [7 * s, 119, 6], chest: [20 * s, 95, 0], pelvis: [hip, 61, -6], roll: -28 * s, handL: s > 0 ? outer : inner, hand: s > 0 ? inner : outer,
    elbowL: s > 0 ? [-23, 83, -44] : [-51, 98, -44], elbow: s > 0 ? [51, 98, -44] : [23, 83, -44], foot: [8, 0, 0], knee: [24, 30, 29], splay: 17,
  });
  let pose = still;
  if (speed > 0.05) pose = blend(pose, blend(vz > 0 ? onward : backward, sideways, (vx / speed) ** 2), smooth(speed));
  if (seated) pose = blend(pose, shape({
    head: [1, 86, 1 - 8 * clamp(vz)], chest: [0, 58, -4 - 4 * clamp(vz)], pelvis: [0, 23, 0], hand: [40, 41, 13 + 10 * clamp(vz)], elbow: [41, 49, -40],
    footL: [22, 3, 19], foot: [-22, 3, 26], kneeL: [-65, 57, 75], knee: [65, 57, 75],
  }), seated);
  return pose;
}

/** 摔晕：一屁股坐下，弹起来，再坐倒，头打转，慢慢停住。t 从落地算起，共 DAZE_TIME 秒 */
export function dazed(t: number): Pose {
  const [head, chest, headZ, chestZ, pelvis, hand, handZ, foot, footZ, toe, knee, kneeZ] = track([
    [0, 133, 105, 0, 0, 70, 77, 0, 0, 0, 0, 31, 27], [0.12, 88, 59, -16, -19, 24, 64, 23, 20, 55, 41, 81, 20],
    [0.25, 109, 82, -34, -27, 48, 131, 14, 78, 59, 43, 106, 20], [0.37, 86, 58, -22, -20, 23, 73, 23, 40, 58, 43, 81, 22],
    [0.5, 85, 58, -8, -13, 23, 7, -6, 0, 44, 0, 76, 42], [DAZE, 81, 58, 5, -12, 23, 6, -6, 0, 44, 0, 76, 42],
  ], t);
  const reel = smooth((t - 0.35) / 0.2) * (1 - smooth((t - 1.7) / 1)), a = (t - 0.5) / 1.5 * TAU; // 头转圈
  const x = -9 * Math.cos(a) * reel, z = 9 * Math.sin(a) * reel;
  return shape({
    head: [x, head, headZ + z], chest: [x * 0.6, chest, chestZ + z * 0.6], pelvis: [0, pelvis, -16 * smooth(t / 0.12)], roll: x,
    hand: [35, hand, handZ], elbow: [32, lerp(95, 41, smooth((t - 0.3) / 0.2)), -41 * smooth(t / 0.4)],
    foot: [lerp(8, 18, smooth(t / 0.12)), foot, footZ], knee: [lerp(8, 33, smooth(t / 0.12)), knee, kneeZ], toe, splay: 17,
  });
}

/** 踢球蓄力：身体前倾，左脚向后高高抬起，微微发抖 */
export function kickWindup(t: number): Pose {
  const a = t / 0.33 * TAU;
  return shape({
    head: [Math.cos(a), 132, 12], chest: [Math.cos(a), 105, 4], pelvis: [Math.cos(a), 70, 0], hand: [24, 65, 48], elbow: [32, 91, -8],
    footL: [-8 - 3 * Math.sin(a), 48 + 2 * Math.cos(a), -43], kneeL: [-8, -4, 25], toeL: -140, foot: [8, 0, 0], knee: [8, 32, 9],
  });
}

/** 踢出：左脚抡到身前高处，带得全身跳起，两臂后甩。up 0–1：抬头时踢得更高 */
export const KICK = 0.4;
export function kick(t: number, up: number): Pose {
  const [hop, headZ, footY, footZ, toe, kneeY, kneeZ, handX, handY, handZ, other] = track([
    [0, 3, 12, 17, 21, -37, 75, 84, 24, 70, 58, 9], [0.05, 12, 11, 58, 81, 55, 137, 58, 38, 84, 15, 21], [0.1, 16, 11, 101, 84, 67, 153, 33, 45, 91, -19, 25],
    [0.2, 9, 9, 113, 54, 65, 122, 25, 42, 84, -28, 17], [0.3, 0, 5, 56, 33, 32, 130, 55, 38, 78, -18, 6], [KICK, -5, 3, 0, 0, 0, 29, 13, 35, 77, 0, 0],
  ], t);
  const lift = Math.sin(clamp(t / KICK) * Math.PI);
  return shape({
    head: [0, 132 + hop, headZ], chest: [0, 105 + hop, 3], pelvis: [0, 70 + hop, 0], hand: [handX, handY, handZ], elbow: [27, 106 + hop * 0.6, -26 * lift],
    footL: [-8, footY * (1 + 0.8 * up), footZ * (1 - 0.4 * up)], kneeL: [-11, kneeY, kneeZ], toeL: toe,
    foot: [8, other, -other * 0.4], knee: [9, 36 + other * 0.3, 26], toe: -other * 2.8,
  });
}

/** 抛出后上身和手的跟随动作：[躯干前移, 头前移, 手 x, y, z, 肘 y, z]。over：从头顶抛 */
export const THROW = 0.33;
export const followThrough = (t: number, over: boolean) => track(over
  ? [[0, -4, -12, 20, 174, -43, 155, 61], [0.055, 3, 10, 20, 166, 62, 97, 51], [0.11, 9, 22, 22, 108, 74, 89, 37], [0.165, 10, 24, 27, 67, 69, 83, 35], [0.22, 8, 19, 32, 59, 45, 81, 26], [THROW, 0, 0, 35, 77, 0, 105, 0]]
  : [[0, 5, 12, 20, 115, 100, 108, 60], [0.06, 4, 11, 21, 113, 105, 85, 41], [0.17, 2, 6, 26, 98, 77, 96, 9], [0.25, 1, 3, 31, 86, 36, 107, 2], [THROW, 0, 0, 35, 77, 0, 105, 0]], t);

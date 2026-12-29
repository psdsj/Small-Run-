import * as THREE from 'three';
import { LONG_PRESS, WINDUP } from '../../../shared/player/interact.ts';
import { solidsNear } from '../../../shared/world/map.ts';
import { probe } from '../../../shared/world/solid.ts';
import { terrainHeight, WATER } from '../../../shared/world/terrain.ts';
import { Btn, carryPoint, CROUCH_H, DAZE_FALL, DAZE_TIME, eyeHeight, isSwimming, STAND_H } from '../../../shared/player/sim.ts';
import * as P from './poses.ts';
import { dyeOf, type Look } from '../../../shared/world/dyes.ts';
import { dyeTexture } from '../world/dye-art.ts';
import { lensAtEye } from '../world/lens.ts';
import { stopAtGlass, touching } from '../levels/fog-glass/touch.ts';
import { isSitting, type View } from '../net/session.ts';

const UP = new THREE.Vector3(0, 1, 0), RIGHT = new THREE.Vector3(1, 0, 0), DEG = Math.PI / 180;
const mixed = (a: number, b: number, k: number) => a + (b - a) * k;
const v3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

// [原版] 体形：头、胸、臀三个球上下相切，头顶正好等于碰撞体高度，四肢是细软管。各姿势下的位置见 poses.ts
const HEAD_R = 0.16, CHEST_R = 0.126, BELLY_R = 0.225, HAND_R = 0.061, LIMB_R = 0.026;
// [原版] 自己低头看到的是另一套身体：没有头和胸，臀部后移，肩膀移到视野两侧，脚的位置不变，因此能看见脚和地面
const NEAR_BACK = 0.37, NEAR_SHOULDER = v3(0.313, -0.212, 0.028);
// 胳膊竖直举起时，平视只有余光能扫到手：手心正好压在画面左右边缘上，露出半个，胳膊在画面外。
// depth：离镜头多远；up：在画面上半部的多高处（1 是顶边），留出角上的房间信息
const NEAR_RAISE = { depth: 0.8, up: 0.66 };

const sphere = new THREE.SphereGeometry(1, 32, 20);
// 头照原版：两侧各一只贴着头面的大眼睛，和喙成直角，正面只看得到一点边；喙是一截短圆柱，与头同色
const BEAK_R = 0.043, BEAK_OUT = 0.112, BEAK_ROOT = 0.12;
/** 原点在喙根，说话时从根部往外鼓 */
const beak = new THREE.CapsuleGeometry(BEAK_R, HEAD_R + BEAK_OUT - BEAK_ROOT - BEAK_R, 10, 24).rotateX(Math.PI / 2);
{
  beak.computeBoundingBox();
  beak.translate(0, 0, BEAK_ROOT - HEAD_R - BEAK_OUT - beak.boundingBox!.min.z);
  // 按从头心看过去的方向取头的贴图，渐变和花纹从头上接着延伸到喙
  const p = beak.getAttribute('position'), uv = beak.getAttribute('uv');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i) - BEAK_ROOT;
    uv.setXY(i, 0.75 + Math.atan2(x, -z) / (Math.PI * 2), 1 - Math.acos(y / Math.hypot(x, y, z)) / Math.PI);
  }
}
/** 眼白和瞳孔是同一个球面的外圈和中心，互不重叠，远看不会闪。CURVE：这个球面的半径，比头小，所以略微鼓出 */
const EYE_R = 0.08, PUPIL_R = 0.052, CURVE = 0.13;
const eyePart = (side: number, from: number, to: number) => new THREE.SphereGeometry(CURVE, 40, 8, 0, Math.PI * 2, from, to - from)
  .translate(0, Math.sqrt(HEAD_R ** 2 - EYE_R ** 2) - Math.sqrt(CURVE ** 2 - EYE_R ** 2), 0).rotateZ(-side * Math.PI / 2);
const RIM = Math.asin(PUPIL_R / CURVE), EDGE = Math.asin(EYE_R / CURVE) + 0.03; // 边缘多出一点，埋进头里
const eyes = [-1, 1].map((side) => ({ white: eyePart(side, RIM, EDGE), pupil: eyePart(side, 0, RIM) }));
/** 平底、圆头的脚；原点在脚踝，离脚底 ANKLE */
const ANKLE = 0.04;
const shoe = new THREE.CapsuleGeometry(0.046, 0.13, 10, 20).rotateX(Math.PI / 2);
{
  const p = shoe.getAttribute('position');
  for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i), (p.getY(i) > 0 ? p.getY(i) * 1.1 : Math.max(-0.018, p.getY(i))) + 0.018 - ANKLE, p.getZ(i) - 0.03);
  shoe.computeVertexNormals();
}

/** 姿势里的一个关节（厘米，z 向前）换算到模型坐标（米，z 向后） */
const joint = (pose: P.Pose, i: number) => v3(pose[i] / 100, pose[i + 1] / 100, -pose[i + 2] / 100);
const ease = (rate: number, dt: number) => 1 - Math.exp(-dt * rate);

/** 一根软管似的肢体：从根部弯向末端，control 是二次贝塞尔曲线的控制点。 */
class Limb {
  readonly tip: THREE.Mesh;
  private static readonly RINGS = 20;
  private static readonly SIDES = 10;
  private tube: THREE.Mesh;
  private dir = v3(); private bend = v3(); private across = v3(); private out = v3(); private at = v3();

  constructor(parent: THREE.Object3D, mat: THREE.Material, tip: THREE.Mesh) {
    const { RINGS, SIDES } = Limb, geo = new THREE.BufferGeometry(), index: number[] = [], count = (RINGS + 1) * (SIDES + 1);
    for (let r = 0; r < RINGS; r++) for (let i = 0; i < SIDES; i++) {
      const a = r * (SIDES + 1) + i, b = a + SIDES + 1;
      index.push(a, a + 1, b, b, a + 1, b + 1);
    }
    geo.setIndex(index);
    for (const name of ['position', 'normal']) geo.setAttribute(name, new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage));
    this.tip = tip;
    this.tube = new THREE.Mesh(geo, mat);
    this.tube.castShadow = tip.castShadow;
    this.tube.frustumCulled = false; // 顶点每帧都变，包围球不可靠
    parent.add(this.tube, tip);
  }

  pose(root: THREE.Vector3, target: THREE.Vector3, control: THREE.Vector3) {
    const { RINGS, SIDES } = Limb, { dir, bend, across, out, at } = this;
    dir.subVectors(target, root);
    bend.subVectors(control, root);
    across.crossVectors(dir, bend); // 曲线在一个平面内，截面的这条轴处处相同
    if (across.lengthSq() < 1e-8) across.crossVectors(dir, Math.abs(dir.x) < Math.abs(dir.y) ? RIGHT : UP);
    across.normalize();
    const pos = this.tube.geometry.getAttribute('position'), nor = this.tube.geometry.getAttribute('normal');
    for (let r = 0, n = 0; r <= RINGS; r++) {
      const t = r / RINGS, u = 1 - t;
      at.copy(root).multiplyScalar(u * u).addScaledVector(control, 2 * u * t).addScaledVector(target, t * t);
      dir.copy(root).multiplyScalar(-u).addScaledVector(control, u - t).addScaledVector(target, t).normalize();
      out.crossVectors(across, dir);
      for (let i = 0; i <= SIDES; i++, n++) {
        const a = i / SIDES * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
        const x = out.x * c + across.x * s, y = out.y * c + across.y * s, z = out.z * c + across.z * s;
        nor.setXYZ(n, x, y, z);
        pos.setXYZ(n, at.x + x * LIMB_R, at.y + y * LIMB_R, at.z + z * LIMB_R);
      }
    }
    pos.needsUpdate = nor.needsUpdate = true;
    this.tip.position.copy(target);
  }

  dispose() { this.tube.geometry.dispose(); }
}

/** 手离开基本姿势去做别的事（抓、指、举）：目标位置、肘的控制点和过渡进度 */
interface Reach { hand: THREE.Vector3; elbow: THREE.Vector3; weight: number }
/** 一套躯干和四肢。near：只给自己在第一人称下看的那一套 */
interface Rig { near: boolean; root: THREE.Group; belly: THREE.Mesh; arms: Limb[]; legs: Limb[]; reach: Reach[] }

function label(name: string) {
  const c = document.createElement('canvas'), g = c.getContext('2d')!;
  const font = '600 44px system-ui, "Microsoft YaHei", sans-serif';
  g.font = font;
  c.width = Math.ceil(g.measureText(name).width) + 48; c.height = 68;
  g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = '#f4efe6e6'; g.beginPath(); g.roundRect(0, 0, c.width, c.height, 34); g.fill();
  g.fillStyle = '#26303a'; g.fillText(name, c.width / 2, 36);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false }));
  tag.scale.set(c.width / 220, c.height / 220, 1);
  return tag;
}

/** grip：捧小件时手心离中线多远；球和空手为 0。shift：东西顶到墙时，被推离平时位置多远（世界坐标），手要跟着 */
interface Held { r: number; grip: number; cloth: boolean; lens: boolean; shift: { x: number; y: number; z: number } }

/** 身旁某处脚下的高度，只算不高于自己的 */
function groundAt(v: View, dx: number, dz: number) {
  const x = v.x + dx, z = v.z + dz;
  let y = terrainHeight(x, z);
  for (const s of solidsNear(x, z)) { const c = probe(s, x, z); if (c.dist < 0 && s.y0 < v.y) y = Math.max(y, Math.min(c.top, v.y)); }
  return y;
}

export class Avatar {
  readonly root = new THREE.Group();
  private head = new THREE.Group();
  private bodyMats: THREE.Material[];
  private chest: THREE.Mesh;
  private body: Rig; private near: Rig;
  private tag: THREE.Sprite;
  private bubble: { sprite: THREE.Sprite; size: THREE.Vector3; until: number } | null = null;
  private mats: THREE.Material[] = [];
  private last: { x: number; y: number; z: number; base: number } | null = null;
  private windup = 0; private held = 0; private lift = 0; private act: { kind: 'kick' | 'throw' | 'lob'; t: number } | null = null;
  private beak: THREE.Mesh; private eyeMat: THREE.MeshLambertMaterial;
  private vx = 0; private vy = 0; private vz = 0; private bodyYaw: number | null = null;
  private time = Math.random() * 60; private beat = Math.random(); private phase = 0; private calm = 0;
  private airTop = -Infinity; private daze = Infinity;
  /** 这一帧有一只脚落地（走、跑）、整个人落地（跳、摔）：0 = 没有，否则是有多重，0–1。脚步声靠它和动作对上 */
  stepped = 0; landed = 0; stroked = 0;
  private strokeAt = 0; // 下一次划水的时刻
  private pacing = false; // 正走着，停下来时要补一步
  /** 各状态的过渡进度 0–1 */
  private mix = { air: 0, sit: 0, swim: 0, held: 0, danger: 0, dangle: 0, leg: 0, back: 0, steady: 0, daze: 0, kick: 0 };

  private bot: boolean;
  /** 头、胸、臀各自的材质：球面带花纹，连着它的四肢只用主色。臀和四肢另有第一人称的一份 */
  private paints: { balls: THREE.MeshLambertMaterial[]; limbs: THREE.MeshLambertMaterial[] }[];
  private look = '';
  private firstPerson = false; private nearShown = false;

  constructor(name: string, bot = false) {
    this.bot = bot;
    const mat = (c: THREE.ColorRepresentation) => { const m = new THREE.MeshLambertMaterial({ color: c }); this.mats.push(m); return m; };
    const ball = () => { const m = mat('#ffffff'); m.map = dyeTexture(0); return m; }; // 一开始就带贴图，上色时才不用重新编译
    // 胳膊和手跟胸，腿和脚跟臀
    const headMat = ball(), chestMat = ball(), bellyMat = ball(), armMat = mat('#ffffff'), legMat = mat('#ffffff');
    const nearBelly = ball(), nearArm = mat('#ffffff'), nearLeg = mat('#ffffff');
    const white = mat('#ffffff'), black = mat('#1c1f24');
    this.paints = [{ balls: [headMat], limbs: [] }, { balls: [chestMat], limbs: [armMat, nearArm] }, { balls: [bellyMat, nearBelly], limbs: [legMat, nearLeg] }];
    this.bodyMats = [headMat, chestMat, bellyMat, armMat, legMat, white, black];

    const part = (parent: THREE.Object3D, geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, sx = 1, sy = sx, sz = sx) => {
      const mesh = new THREE.Mesh(geo, m);
      mesh.position.set(x, y, z); mesh.scale.set(sx, sy, sz); mesh.castShadow = true;
      parent.add(mesh);
      return mesh;
    };
    const rig = (near: boolean, limb: THREE.Material, belly: THREE.Material, leg: THREE.Material): Rig => {
      const root = new THREE.Group();
      this.root.add(root);
      const made: Rig = {
        near, root, belly: part(root, sphere, belly, 0, 0, 0, BELLY_R),
        arms: [0, 1].map(() => new Limb(root, limb, part(root, sphere, limb, 0, 0, 0, HAND_R))),
        legs: [0, 1].map(() => new Limb(root, leg, part(root, shoe, leg, 0, 0, 0))),
        reach: [0, 1].map(() => ({ hand: v3(), elbow: v3(), weight: 0 })),
      };
      if (near) root.traverse((o) => { o.castShadow = false; }); // 影子由完整的那套身体投
      return made;
    };
    this.body = rig(false, armMat, bellyMat, legMat);
    this.near = rig(true, nearArm, nearBelly, nearLeg);
    this.chest = part(this.body.root, sphere, chestMat, 0, 0, 0, CHEST_R);
    part(this.head, sphere, headMat, 0, 0, 0, HEAD_R);
    this.beak = part(this.head, beak, headMat, 0, 0, -BEAK_ROOT);
    this.eyeMat = white; white.emissive.set('#ffffff');
    for (const eye of eyes) { part(this.head, eye.white, white, 0, 0, 0); part(this.head, eye.pupil, black, 0, 0, 0); }
    this.body.root.add(this.head);
    this.tag = label(name);
    this.root.add(this.tag);
  }

  /** 画镜子里的影像前后调用。第一人称下完整的身体平时只留影子，镜子里要照出来，给自己看的那一套则不能出现 */
  reflect(on: boolean) {
    if (!this.firstPerson) return;
    for (const m of this.bodyMats) m.colorWrite = m.depthWrite = on;
    this.near.root.visible = !on && this.nearShown;
  }

  /** 每帧调用，没有变化时什么都不做 */
  setLook(look: Look) {
    const key = look.join();
    if (key === this.look) return;
    this.look = key;
    look.forEach((dye, i) => {
      for (const m of this.paints[i].balls) m.map = dyeTexture(dye);
      for (const m of this.paints[i].limbs) m.color.set(dyeOf(dye).colors[0]);
    });
  }

  /** 名牌贴近镜头时隐藏，否则抱着队友会挡住整个视野。 */
  showTag(camera: THREE.Vector3, isSelf: boolean) {
    const distance = Math.hypot(camera.x - this.root.position.x, camera.z - this.root.position.z), near = distance < 2.6;
    this.tag.visible = !isSelf && !near;
    if (this.bubble) {
      const front = near && !this.bot; // 模拟玩家的气泡只报动作名，始终留在头顶，不挡身体
      if (performance.now() > this.bubble.until) this.clearBubble();
      else {
        // 面对面时头顶在视野外，改画在胸前并盖住身体
        const s = this.bubble.sprite;
        s.position.y = this.tag.position.y + (front ? -0.45 - 0.35 * distance : 0.36);
        s.scale.copy(this.bubble.size).multiplyScalar(front ? Math.max(0.15, distance / 2.6) : 1);
        s.material.depthTest = !front;
        s.renderOrder = front ? 1 : 0;
        s.visible = !isSelf;
      }
    }
  }

  /**
   * firstPerson：第一人称时的镜头，否则为 null。这时完整的身体只留影子，改画给自己看的那一套；举起的手要按画面边缘来摆。
   * under：脚下踩着的人；loaded：头上有人（这时不颠，否则头脚会脱开）
   */
  update(v: View, dt: number, firstPerson: THREE.PerspectiveCamera | null, hideHands: boolean, held: Held, voice: number, night: number, under: { id: number; x: number; z: number } | null, loaded: boolean) {
    // 动画完全由显示位置推导，网络上不需要同步动画状态
    const { mix } = this, base = under?.id ?? 0, ax = v.x - (under?.x ?? 0), az = v.z - (under?.z ?? 0); // 踩着人时只算相对移动
    if (this.last && dt > 0 && this.last.base === base) {
      const vx = (ax - this.last.x) / dt, vz = (az - this.last.z) / dt, k = ease(12, dt), cap = Math.min(1, 8 / Math.max(8, Math.hypot(vx, vz)));
      this.vx += (vx * cap - this.vx) * k; this.vz += (vz * cap - this.vz) * k;
      this.vy += (Math.max(-20, Math.min(8, (v.y - this.last.y) / dt)) - this.vy) * ease(25, dt);
    }
    this.last = { x: ax, y: v.y, z: az, base };
    this.time += dt;
    const swim = isSwimming(v), sit = isSitting(v), air = !v.grounded && !v.held && !swim;

    // 起跳蹬地的那一下：按着跳跃键离地才算，走下台阶不算
    const jumped = air && this.airTop === -Infinity && !v.hanging && (v.buttons & Btn.Jump) !== 0;
    // 摔落：与模拟用同一条规则，从落地那一刻算起
    if (air) this.airTop = Math.max(this.airTop, v.y);
    const fallen = this.airTop - v.y;
    // 落差太小的不算：下坡时会有一两帧离地
    this.landed = !air && !v.held && fallen > 0.25 ? Math.min(1, 0.35 + fallen * 0.2) : 0;
    if (!air) {
      if (fallen > DAZE_FALL - 0.1 && v.y > WATER - 0.3 && !v.held) this.daze = 0;
      this.airTop = -Infinity;
    }
    this.daze += dt;
    if (this.daze > 0.3 && v.h > CROUCH_H) this.daze = Infinity; // 其实没有摔晕

    // 蓄力与出手：从按键和手中物品的变化推导
    const long = this.windup > LONG_PRESS;
    if (this.held < 0 && !v.holding && long) this.act = { kind: this.lift > 0.5 ? 'throw' : v.grounded && !sit && !swim && !v.held ? 'kick' : 'lob', t: 0 };
    else if (this.act && (this.act.t += dt) > (this.act.kind === 'kick' ? P.KICK : P.THROW)) this.act = null;
    this.windup = v.holding < 0 && v.buttons & Btn.Drop ? Math.min(WINDUP, this.windup + dt) : 0;
    this.held = v.holding; this.lift = v.lift;
    const wind = Math.max(0, this.windup - LONG_PRESS) / (WINDUP - LONG_PRESS);

    // 说话时嘴会动；眼睛在夜里发光
    this.beak.scale.set(1 + voice * 0.5, 1 + voice * 0.9, 1 + voice * 0.6);
    this.eyeMat.emissiveIntensity = night * 0.7;

    // 头立即转向，身体滞后跟上
    const speed = Math.hypot(this.vx, this.vz);
    this.bodyYaw ??= v.yaw;
    let twist = Math.atan2(Math.sin(v.yaw - this.bodyYaw), Math.cos(v.yaw - this.bodyYaw));
    twist *= Math.exp(-dt * (firstPerson ? 30 : speed > 0.3 ? 10 : 3));
    twist = Math.max(-0.9, Math.min(0.9, twist));
    this.bodyYaw = v.yaw - twist;

    // 过渡进度
    const go = (key: keyof typeof mix, to: number, rate: number) => { mix[key] += (to - mix[key]) * ease(rate, dt); if (Math.abs(to - mix[key]) < 1e-3) mix[key] = to; };
    go('air', air ? 1 : 0, 20); go('sit', sit ? 1 : 0, 12); go('swim', swim ? 1 : 0, 10); go('held', v.held ? 1 : 0, 12);
    go('danger', air && fallen > DAZE_FALL * 0.6 ? 1 : 0, 6); go('steady', loaded ? 1 : 0, 10);
    const canKick = v.lift < 0.5 && v.grounded && !sit && !swim && !v.held, tense = Math.min(1, wind / 0.75);
    go('leg', canKick ? tense : 0, 14); go('back', canKick ? 0 : tense, 14); // 踢球抬腿，抛投后仰
    const dazed = this.daze < DAZE_TIME;
    if (dazed) mix.daze = 1; else go('daze', 0, 10);
    if (this.act?.kind === 'kick') mix.kick = 1; else go('kick', 0, 25);
    const sin = Math.sin(this.bodyYaw), cos = Math.cos(this.bodyYaw);
    go('dangle', sit && !v.held && v.y - Math.max(groundAt(v, -sin * 0.45 - cos * 0.1, -cos * 0.45 + sin * 0.1), groundAt(v, -sin * 0.45 + cos * 0.1, -cos * 0.45 - sin * 0.1)) > 0.35 ? 1 : 0, 10);
    if (speed < 0.2 && !air) this.calm = Math.min(1, this.calm + dt / 10); else this.calm = Math.max(0, this.calm - dt);

    // 全身姿势：从基本的站、蹲、走跑开始，逐层盖上别的状态
    const right = this.vx * cos - this.vz * sin, ahead = -this.vx * sin - this.vz * cos, low = Math.max(0, Math.min(1, (STAND_H - v.h) / (STAND_H - CROUCH_H)));
    const gait = { speed, fx: speed > 1e-3 ? right / speed : 0, fz: speed > 1e-3 ? ahead / speed : 1, crouch: low };
    const arms = [0, 1].map((i) => v.holding !== 0 || (v.buttons & (i ? Btn.RaiseR | Btn.Drop : Btn.RaiseL | Btn.Use)) !== 0);
    this.beat = (this.beat + dt / mixed(P.IDLE, P.CROUCH_IDLE, low)) % 1;
    const before = this.phase;
    this.phase = speed > 0.05 ? (this.phase + dt / P.period(gait)) % 1 : 0;
    // 两只脚分别在相位 0 和 0.5 着地（见 poses.ts 的 walk）；跑得越快踩得越重，蹲着走放轻
    const afoot = v.grounded && !swim && !sit && !v.held && speed > 0.4 && (this.phase < before || (before < 0.5 && this.phase >= 0.5));
    this.stepped = afoot ? Math.min(1, 0.3 + speed * 0.2) * (1 - 0.5 * low) : 0;
    // [原版] 除了走和跑，起跳和停步也各有一声：停下时后脚跟上来踩稳
    // 一游动就划第一下，之后每 1.66 秒一下，正好是游泳动作里手臂划三圈、身体摆一个来回；停在水里踩水不出声
    this.stroked = 0;
    if (swim && !v.held && speed > 0.4 && this.time >= this.strokeAt) { this.stroked = Math.min(1, 0.5 + speed * 0.2); this.strokeAt = this.time + 1.66; }
    const afield = v.grounded && !swim && !sit && !v.held;
    if (afield && speed > 1.2) this.pacing = true;
    else if (this.pacing && (!afield || speed < 0.5)) { this.pacing = false; if (afield && !this.stepped) this.stepped = 0.45 * (1 - 0.5 * low); }
    if (jumped && !v.held) this.stepped = 0.8;
    let pose = P.blend(P.idle(this.beat, this.calm, mix.steady), P.crouchIdle(this.beat, mix.steady), low);
    if (speed > 0.05) pose = P.blend(pose, P.walk(gait, this.phase, !arms[0] && !arms[1], mix.steady), Math.min(1, speed / 0.6));
    if (mix.leg) pose = P.blend(pose, P.kickWindup(this.time), mix.leg);
    if (mix.air) pose = P.blend(pose, P.airborne(this.time, this.vy, low, mix.danger), mix.air);
    if (mix.swim) pose = P.blend(pose, P.swimming(this.time, mix.steady), mix.swim);
    if (mix.sit) pose = P.blend(pose, P.sitting(this.time, mix.dangle), mix.sit);
    if (mix.held) pose = P.blend(pose, P.carried(this.time, right, ahead, low), mix.held);
    if (mix.kick) pose = P.blend(pose, P.kick(this.act?.kind === 'kick' ? this.act.t : P.KICK, Math.max(0, v.pitch) / 1.5), mix.kick);
    if (mix.daze) pose = P.blend(pose, P.dazed(Math.min(DAZE_TIME, this.daze)), mix.daze);
    pose = [...pose];
    let follow: number[] | null = null;
    if (this.act && this.act.kind !== 'kick') { // 上身随出手前倾
      follow = P.followThrough(this.act.t, this.act.kind === 'throw');
      pose[P.CHEST + 2] += follow[0]; pose[P.HEAD + 2] += follow[1];
    } else if (mix.back) { pose[P.CHEST + 2] -= 6.5 * mix.back; pose[P.HEAD + 2] -= 18.5 * mix.back; }

    this.root.position.set(v.x, v.y, v.z);
    this.root.rotation.y = this.bodyYaw;
    this.chest.position.copy(joint(pose, P.CHEST));
    this.head.position.copy(joint(pose, P.HEAD));
    this.head.rotation.set(v.pitch * (v.pitch > 0 ? 0.8 : 0.7), twist, -pose[P.ROLL] * DEG, 'YXZ');
    for (const m of this.bodyMats) m.colorWrite = m.depthWrite = !firstPerson;
    this.tag.position.y = eyeHeight(v.h) + 0.45;
    this.firstPerson = !!firstPerson;
    this.near.root.visible = this.nearShown = !!firstPerson && !hideHands;
    for (const rig of firstPerson ? [this.body, this.near] : [this.body]) this.poseRig(rig, v, dt, held, twist, pose, follow, wind, firstPerson);
  }

  private poseRig(rig: Rig, v: View, dt: number, held: Held, twist: number, pose: P.Pose, follow: number[] | null, wind: number, camera: THREE.PerspectiveCamera | null) {
    const { near } = rig, eye = eyeHeight(v.h), sit = isSitting(v), holdRadius = held.r;
    rig.belly.position.copy(joint(pose, P.PELVIS));
    // 第一人称坐着时，影子的臀部也后移：贴地处的阴影有条纹，要让可见的那个臀部盖住
    if (near || (sit && this.near.root.visible)) rig.belly.position.z += NEAR_BACK;
    const touch = !v.holding || held.cloth ? touching(v) : null;
    const shift = v3(held.shift.x, held.shift.y, held.shift.z).applyAxisAngle(UP, -this.root.rotation.y);
    for (const i of [0, 1]) {
      const side = i ? 1 : -1, foot = joint(pose, P.FOOT[i]), { tip } = rig.legs[i];
      foot.y += ANKLE;
      tip.rotation.set(pose[P.TOE[i]] * DEG, -pose[P.SPLAY[i]] * DEG, 0, 'YXZ');
      rig.legs[i].pose(v3(side * 0.08, rig.belly.position.y - 0.117, rig.belly.position.z), foot, joint(pose, P.KNEE[i]));

      // 手臂：基本姿势之上，抓、指、举各有目标
      const chest = joint(pose, P.CHEST), shoulder = near ? v3(side * NEAR_SHOULDER.x, eye + NEAR_SHOULDER.y, NEAR_SHOULDER.z) : chest;
      const raise = v.buttons & (i ? Btn.RaiseR : Btn.RaiseL), point = v.buttons & (i ? Btn.Drop : Btn.Use);
      const goal = v3(), elbow = v3(side * 0.34, chest.y - 0.03, 0.07), carrier = { x: 0, y: 0, z: 0, h: v.h, yaw: 0, lift: v.lift };
      let busy = true;
      if (follow) {
        goal.set(side * follow[2] / 100, follow[3] / 100 + v.h - STAND_H, -follow[4] / 100);
        elbow.set(side * 0.33, follow[5] / 100 + v.h - STAND_H, -follow[6] / 100);
      } else if (held.lens && v.buttons & Btn.Use) { // 双手把镜筒举到眼前
        const at = lensAtEye(v, 'lens')!;
        goal.set(at.x - v.x, at.y - v.y - 0.02, at.z - v.z).applyAxisAngle(UP, -this.root.rotation.y).add(v3(side * held.grip, 0, 0).applyAxisAngle(UP, twist));
        elbow.set(side * 0.4, chest.y + 0.02, -0.08).applyAxisAngle(UP, twist);
      } else if (held.grip) {
        const at = carryPoint(carrier, holdRadius, true);
        goal.set(side * held.grip, at.y - 0.03, at.z + 0.03).applyAxisAngle(UP, twist).add(shift);
        elbow.lerp(v3(side * 0.44, chest.y + 0.11, 0), v.lift).applyAxisAngle(UP, twist);
      } else if (v.holding) {
        const r = holdRadius || 0.2, at = carryPoint(carrier, r);
        if (holdRadius) goal.set(side * Math.min(r, 0.4) * (1 - v.lift * 0.35), at.y - r * mixed(0.35, 0.8, v.lift), at.z + r * 0.3 * (1 - v.lift) + wind * 0.2 * v.lift);
        else goal.set(side * 0.2, v.h + 0.08, 0); // 托住队友的脚
        elbow.lerp(v3(side * (0.44 + 0.06 * wind), chest.y + 0.11 + 0.3 * wind, -0.43 * wind), holdRadius ? v.lift : 1);
        goal.applyAxisAngle(UP, twist).add(shift); elbow.applyAxisAngle(UP, twist);
      } else if (raise && point) { // 边举手边指：侧平举，学飞机
        goal.set(side * (near ? 0.69 : 0.61), eye + (near ? -0.2 : -0.34), near ? 0.08 : 0);
        elbow.set(side * 0.34, chest.y - 0.02, 0.08);
      } else if (raise) {
        if (near && camera) {
          const { depth, up } = NEAR_RAISE, top = depth * Math.tan(camera.fov * DEG / 2), edge = top * camera.aspect;
          goal.set(side * edge, top * up, -depth);
          elbow.set(side * (edge + 0.12), top * up - 0.25, -depth * 0.6); // 肩和肘都在画面边缘以外，整条胳膊就不会露出来
          for (const p of [goal, elbow]) { p.applyAxisAngle(RIGHT, v.pitch).applyAxisAngle(UP, twist); p.y += eye; }
        } else {
          goal.set(side * 0.26, eye + 0.2, chest.z);
          elbow.set(side * 0.45, chest.y - 0.01, 0.03);
        }
      } else if (point) {
        goal.set(side * (near ? -0.05 : 0.16), 0.08, -0.62).applyAxisAngle(RIGHT, v.pitch).applyAxisAngle(UP, twist).add(shoulder);
        elbow.set(side * 0.22, 0.03, -0.03).applyAxisAngle(UP, twist).add(chest);
      } else busy = false;
      if (touch && (held.cloth || point)) { // 擦用双手按着布；写时左键伸左手、右键伸右手，手掌放在笔尖旁边，不挡住刚写的字
        goal.set(touch.x - v.x, touch.y - v.y - (held.cloth ? 0 : 0.05), touch.z - v.z).applyAxisAngle(UP, -this.root.rotation.y);
        goal.x += held.cloth ? side * held.grip * 0.7 : side * 0.03;
        busy = true;
      }
      const reach = rig.reach[i];
      if (busy) {
        // 从闲着开始：直接以目标为准，由 weight 从当前姿势过渡过去
        const k = reach.weight < 0.02 || follow ? 1 : ease(18, dt);
        reach.hand.lerp(goal, k); reach.elbow.lerp(elbow, k);
      }
      reach.weight = follow ? 1 : reach.weight + ((busy ? 1 : 0) - reach.weight) * ease(busy ? 14 : 10, dt);
      const hand = joint(pose, P.HAND[i]).lerp(reach.hand, reach.weight), bend = joint(pose, P.ELBOW[i]).lerp(reach.elbow, reach.weight);
      if (near) bend.x = side * Math.max(side * bend.x, NEAR_SHOULDER.x); // 肩膀在视野两侧，肘不能往里折
      hand.applyAxisAngle(UP, this.root.rotation.y);
      hand.x = stopAtGlass(v, hand.x + v.x, 0.06) - v.x;
      hand.applyAxisAngle(UP, -this.root.rotation.y);
      rig.arms[i].pose(shoulder, hand, bend);
    }
  }

  /** 头顶显示一句话。 */
  say(text: string) {
    this.clearBubble();
    const sprite = label(text);
    this.bubble = { sprite, size: sprite.scale.clone(), until: performance.now() + 5000 + text.length * 60 };
    this.root.add(this.bubble.sprite);
  }

  private clearBubble() {
    const s = this.bubble?.sprite;
    if (!s) return;
    s.removeFromParent(); s.material.map?.dispose(); s.material.dispose();
    this.bubble = null;
  }

  dispose() {
    this.clearBubble();
    this.root.removeFromParent();
    for (const { arms, legs } of [this.body, this.near]) for (const l of [...arms, ...legs]) l.dispose();
    for (const m of this.mats) m.dispose();
    this.tag.material.map?.dispose();
    this.tag.material.dispose();
  }
}

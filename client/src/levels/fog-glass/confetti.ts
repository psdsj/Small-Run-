// 答对时从两间房的天花板飘落的彩纸。只有画面，每个人看到的位置不必相同，所以可以用随机数。
import * as THREE from 'three';
import { ROOF, ROOM_ZONES } from '../../../../shared/levels/fog-glass/layout.ts';
import { solidsNear } from '../../../../shared/world/map.ts';
import { probe } from '../../../../shared/world/solid.ts';

const PER_ROOM = 180, POUR = 3, STAY = 14, SHRINK = 1; // 每间几片；多久撒完；多久后开始消失；消失用时（秒）
const COLORS = ['#e4572e', '#f2c14e', '#4fa3d9', '#6cc070', '#ff8fa3', '#fff6e2'];
interface Piece { x: number; z: number; floor: number; delay: number; time: number; phase: number; sway: number; spin: number; yaw: number }

const between = (a: number, b: number) => a + (b - a) * Math.random();
const TOP = ROOF - 0.02;

/** (x, z) 处最高的台面或地板，彩纸落在上面 */
function floorAt(x: number, z: number) {
  let y = 0;
  for (const s of solidsNear(x, z)) if (s.y1 < ROOF - 1 && probe(s, x, z).dist < 0) y = Math.max(y, s.y1);
  return y;
}

export class Confetti {
  private mesh: THREE.InstancedMesh<THREE.PlaneGeometry, THREE.MeshLambertMaterial>;
  private pieces: Piece[] = []; private age = Infinity; private dummy = new THREE.Object3D();

  constructor(scene: THREE.Scene) {
    // 一直留在场景里，平时一片也不画：临时加入会当场编译着色器，卡一下
    const n = PER_ROOM * ROOM_ZONES.length, color = new THREE.Color();
    this.mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.035, 0.06), new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }), n);
    for (let i = 0; i < n; i++) this.mesh.setColorAt(i, color.set(COLORS[i % COLORS.length]));
    this.mesh.count = 0; this.mesh.frustumCulled = false;
    scene.add(this.mesh);
  }

  start() {
    this.age = 0;
    this.pieces = ROOM_ZONES.flatMap((room) => Array.from({ length: PER_ROOM }, () => {
      const x = between(room.x[0] + 0.45, room.x[1] - 0.45), z = between(room.z[0] + 0.45, room.z[1] - 0.45), floor = floorAt(x, z) + between(0.004, 0.012);
      return { x, z, floor, delay: between(0, POUR), time: (TOP - floor) / between(0.7, 1.2), phase: between(0, 6.3), sway: between(0.05, 0.2), spin: between(3, 8), yaw: between(0, 6.3) };
    }));
  }

  update(dt: number) {
    this.age += dt;
    const { mesh, dummy } = this, shown = this.age < STAY + SHRINK;
    mesh.count = shown ? this.pieces.length : 0;
    if (!shown) return;
    const size = Math.min(1, (STAY + SHRINK - this.age) / SHRINK);
    this.pieces.forEach((p, i) => {
      const t = this.age - p.delay, left = Math.max(0, p.time - t); // 还有多久落地
      // 摆动和翻转都按剩余时间算，落地时正好停在 (x, z) 并且躺平
      dummy.position.set(p.x + p.sway * Math.sin(left * 2.5) * Math.cos(p.phase), p.floor + (TOP - p.floor) * left / p.time, p.z + p.sway * Math.sin(left * 2.5) * Math.sin(p.phase));
      dummy.rotation.set(-Math.PI / 2 + left * p.spin, p.yaw + left, 0, 'YXZ');
      dummy.scale.setScalar(t < 0 ? 0 : size);
      dummy.updateMatrix(); mesh.setMatrixAt(i, dummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
  }
}

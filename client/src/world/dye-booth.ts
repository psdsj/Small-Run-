// 染色棚里要单独画的部分：颜料盘的 30 格颜料、镜面和顶灯。棚子和台子是 Solid，由 world.ts 画；规则见 shared/player/paint.ts。
import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BOOTH_LAMP, MIRROR, TRAY, WELL_R, WELLS } from '../../../shared/world/dye-booth.ts';
import { reflection } from '../env/shared.ts';
import { dyeTexture } from './dye-art.ts';
import { lighting } from './lighting.ts';

const MIRROR_RANGE = 30;         // 离镜子这么远就不再照，只剩一块灰蓝的板
const MIRROR_SIZE = [384, 640, 1024]; // 低、中、高画质下影像的高度（像素）

export class DyeBooth {
  private lamp = new THREE.PointLight('#fff0d8', lighting.roomLamp, 9, 1.2);
  private mirror: Reflector; private quality = -1;

  /** reflecting：画镜中影像的前后各调用一次，让自己的身体在镜子里完整地出现 */
  constructor(scene: THREE.Scene, reflecting: (on: boolean) => void) {
    // 朝向要转在物体上：Reflector 按物体的朝向算镜面，转几何体的话影像会全被裁掉。颜色取中灰，影像才不偏暗
    const glass = new THREE.PlaneGeometry(MIRROR.w, MIRROR.h), mirror = this.mirror = new Reflector(glass, { clipBias: 0.003, color: new THREE.Color(0.5, 0.5, 0.5) });
    const far = new THREE.Mesh(glass, new THREE.MeshLambertMaterial({ color: '#9fb4c4' })), reflect = mirror.onBeforeRender;
    mirror.position.set(MIRROR.x + 0.004, MIRROR.y, MIRROR.z); far.position.set(MIRROR.x + 0.002, MIRROR.y, MIRROR.z);
    mirror.rotation.y = far.rotation.y = Math.PI / 2;
    mirror.onBeforeRender = (...args) => {
      if (reflection.active) return; // 水面的倒影里不再照一遍
      reflection.active = true; reflecting(true);
      reflect.apply(mirror, args);
      reflecting(false); reflection.active = false;
    };
    scene.add(mirror, far);

    // 以斜面为基准：本地 +Y 沿斜面往上，朝外的一面是 -Z，和人物的正面一致，颜料在盘里和涂到身上是同一个样子
    const tray = new THREE.Group(), paint = new THREE.SphereGeometry(1, 32, 20), rims: THREE.BufferGeometry[] = [];
    tray.position.set(TRAY.x, TRAY.y, TRAY.z); tray.rotation.x = Math.PI / 2 - TRAY.tilt;
    WELLS.forEach(({ x, up }, i) => {
      const blob = new THREE.Mesh(paint, new THREE.MeshLambertMaterial({ map: dyeTexture(i + 1) }));
      blob.position.set(x, up, 0); blob.scale.set(WELL_R, WELL_R, WELL_R * 0.4); blob.receiveShadow = true;
      tray.add(blob);
      rims.push(new THREE.TorusGeometry(WELL_R, 0.011, 10, 32).translate(x, up, -0.006));
    });
    const rim = new THREE.Mesh(mergeGeometries(rims), new THREE.MeshLambertMaterial({ color: '#26303a' }));
    rim.receiveShadow = true;
    tray.add(rim);
    const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.05, 24), new THREE.MeshBasicMaterial({ color: '#fff6e2' }));
    shade.position.set(BOOTH_LAMP.x, BOOTH_LAMP.ceiling - 0.03, BOOTH_LAMP.z);
    this.lamp.position.set(BOOTH_LAMP.x, BOOTH_LAMP.y, BOOTH_LAMP.z);
    scene.add(tray, shade, this.lamp);
  }

  /** quality：0 低、1 中、2 高 */
  update(camera: THREE.Camera, quality: number) {
    this.lamp.intensity = lighting.roomLamp; // 光强可以在调参面板里改
    this.mirror.visible = camera.position.distanceTo(this.mirror.position) < MIRROR_RANGE;
    if (quality === this.quality) return;
    this.quality = quality;
    const h = MIRROR_SIZE[quality];
    this.mirror.getRenderTarget().setSize(Math.round(h * MIRROR.w / MIRROR.h), h);
  }
}

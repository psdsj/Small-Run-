// 染色棚里要单独画的部分：颜料盘的 30 格颜料和顶灯。棚子和台子是 Solid，由 world.ts 画；规则见 shared/player/paint.ts。
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BOOTH_LAMP, TRAY, WELL_R, WELLS } from '../../../shared/world/dye-booth.ts';
import { dyeTexture } from './dye-art.ts';
import { lighting } from './lighting.ts';

export class DyeBooth {
  private lamp = new THREE.PointLight('#fff0d8', lighting.roomLamp, 9, 1.2);

  constructor(scene: THREE.Scene) {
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

  /** 光强可以在调参面板里改 */
  update() { this.lamp.intensity = lighting.roomLamp; }
}

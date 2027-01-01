// 一个环境的地面和全部自然景物。只有玩家所在的那个会被画出来，第一次进入时才生成。
import * as THREE from 'three';
import { PALETTE } from '../../../shared/world/solid.ts';
import { type Environment, GROUND, type WildId } from '../../../shared/world/terrain.ts';
import { createGround } from './ground.ts';
import { createGrass } from './grass.ts';
import { DEV_TOOLS } from '../../../shared/flags.ts';
import { createRocks } from './rocks.ts';
import { Shade } from './shade.ts';
import { createTestPaths } from './test-paths.ts';
import { createForest } from './trees.ts';
import { createWater } from './water.ts';
import { createBridge } from './bridge.ts';

/** 雾的浓度：越大越看不远 */
export const FOG = { island: 0.0016, mountain: 0.00075, valley: 0.0011, coast: 0.0016, levels: 0.003 };

export interface Backdrop {
  readonly group: THREE.Group;
  /** 每帧调用。sun 是指向太阳的方向 */
  follow(camera: THREE.Camera, sun: THREE.Vector3): void;
  /** 0 低、1 中、2 高 */
  setQuality(level: number): void;
}
export const createBackdrop = (e: Environment, renderer: THREE.WebGLRenderer): Backdrop => (e.id === 'levels' ? new Flat(e) : new Scenery(e as Wild, renderer));
type Wild = Environment & { id: WildId };

/** 关卡场地：只有一块伸到雾里的素色平地 */
class Flat implements Backdrop {
  readonly group = new THREE.Group();
  constructor(e: Environment) {
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(1800, 1800).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: PALETTE.floor }));
    floor.position.set(e.x, GROUND, 0); floor.receiveShadow = true;
    this.group.add(floor);
  }
  follow() {}
  setQuality() {}
}

class Scenery implements Backdrop {
  readonly group = new THREE.Group();
  private center: number;
  private ahead = new THREE.Vector3();
  private grass: ReturnType<typeof createGrass>;
  private water: ReturnType<typeof createWater>;
  private shade: Shade;
  private forest: ReturnType<typeof createForest>;
  private bridge: ReturnType<typeof createBridge> | null = null;

  constructor(e: Wild, renderer: THREE.WebGLRenderer) {
    const ground = createGround(e);
    this.shade = new Shade(e, ground.far, renderer);
    this.center = e.x;
    this.forest = createForest(e, ground, renderer);
    this.grass = createGrass(e, ground);
    this.water = createWater(e, ground, FOG[e.id], () => [this.grass.group]);
    this.group.position.x = e.x;
    this.group.add(ground.group, this.forest.group, createRocks(e), this.grass.group, this.water.mesh);
    if (e.id === 'coast') this.group.add((this.bridge = createBridge()).group);
    if (DEV_TOOLS && e.id === 'island') this.group.add(createTestPaths());
  }

  follow(camera: THREE.Camera, sun: THREE.Vector3) {
    const x = camera.position.x - this.center, { z } = camera.position;
    this.grass.follow(x, z, camera.getWorldDirection(this.ahead)); this.forest.follow(x, z); this.shade.update(sun);
    this.bridge?.follow(camera, sun);
  }

  setQuality(level: number) {
    this.grass.setDensity([0.2, 0.55, 1][level]);
    this.water.setMirror(level > 0);
    this.bridge?.setQuality(level);
  }
}

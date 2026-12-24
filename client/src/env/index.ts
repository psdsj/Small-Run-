// 一个环境的全部自然景物。只有玩家所在的那个会被画出来，第一次进入时才生成。
import * as THREE from 'three';
import type { Environment } from '../../../shared/world/terrain.ts';
import { createGround } from './ground.ts';
import { createGrass } from './grass.ts';
import { createRocks } from './rocks.ts';
import { Shade } from './shade.ts';
import { createForest } from './trees.ts';
import { createWater } from './water.ts';

/** 雾的浓度：越大越看不远 */
export const FOG = { island: 0.0016, mountain: 0.00075, valley: 0.0011 };

export class Scenery {
  readonly group = new THREE.Group();
  private center: number;
  private ahead = new THREE.Vector3();
  private grass: ReturnType<typeof createGrass>;
  private water: ReturnType<typeof createWater>;
  private shade: Shade;
  private forest: ReturnType<typeof createForest>;

  constructor(e: Environment, renderer: THREE.WebGLRenderer) {
    const ground = createGround(e);
    this.shade = new Shade(e, ground.far, renderer);
    this.center = e.x;
    this.forest = createForest(e, ground, renderer);
    this.grass = createGrass(e, ground);
    this.water = createWater(e, ground, FOG[e.id], () => [this.grass.group]);
    this.group.position.x = e.x;
    this.group.add(ground.group, this.forest.group, createRocks(e), this.grass.group, this.water.mesh);
  }

  /** 每帧调用。sun 是指向太阳的方向 */
  follow(camera: THREE.Camera, sun: THREE.Vector3) {
    const x = camera.position.x - this.center, { z } = camera.position;
    this.grass.follow(x, z, camera.getWorldDirection(this.ahead)); this.forest.follow(x, z); this.shade.update(sun);
  }

  /** 0 低、1 中、2 高 */
  setQuality(level: number) {
    this.grass.setDensity([0.2, 0.55, 1][level]);
    this.water.setMirror(level > 0);
  }
}

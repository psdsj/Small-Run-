// 一个环境的全部自然景物。只有玩家所在的那个会被画出来，第一次进入时才生成。
import * as THREE from 'three';
import type { Environment } from '../../../shared/world/terrain.ts';
import { createGround } from './ground.ts';
import { createDistantForest, createGrass, createRocks, createTrees } from './plants.ts';
import { texturesReady } from './shared.ts';
import { createWater } from './water.ts';

/** 雾的浓度：越大越看不远 */
export const FOG = { island: 0.0026, mountain: 0.00085, valley: 0.0013 };

export class Scenery {
  readonly group = new THREE.Group();
  private center: number;
  private grass: ReturnType<typeof createGrass>;
  private water: ReturnType<typeof createWater>;

  constructor(e: Environment, renderer: THREE.WebGLRenderer) {
    const ground = createGround(e);
    this.center = e.x;
    this.grass = createGrass(e, ground);
    this.water = createWater(e, ground, FOG[e.id], () => [this.grass.mesh]);
    this.group.position.x = e.x;
    this.group.add(ground.group, createTrees(e), createRocks(e), this.grass.mesh, this.water.mesh);
    void texturesReady.then(() => this.group.add(createDistantForest(e, ground, renderer))); // 远处的树要先有枝叶贴图才能拍
  }

  follow(x: number, z: number) { this.grass.follow(x - this.center, z); }

  /** 0 低、1 中、2 高 */
  setQuality(level: number) {
    this.grass.setDensity([0.15, 0.5, 1][level]);
    this.water.setMirror(level > 0);
  }
}

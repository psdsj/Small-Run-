import * as THREE from 'three';
import { propSpawns } from '../../../shared/world/map.ts';
import { symbolTexture } from '../levels/fog-glass/symbol-art.ts';
import type { PropView } from '../net/session.ts';
import { nature } from '../env/shared.ts';
import { lighting } from './lighting.ts';
import type { LevelContext } from '../levels/level.ts';
import { BRISTLE, buildProp, setGloss } from './prop-models.ts';
import { dyeTexture } from './dye-art.ts';
import { dipSound, grabSound } from './sounds.ts';

/** holder：上一帧在谁手里；null = 上一帧还没见到它，这时不知道是不是刚被抓起 */
interface Item { root: THREE.Object3D; gap: number; last: THREE.Vector3 | null; holder: number | null; puffs?: THREE.Sprite[]; glow?: THREE.MeshLambertMaterial; paint?: THREE.MeshStandardMaterial; dye: number; lamp?: THREE.SpotLight; hint?: { face: THREE.MeshStandardMaterial; symbol: THREE.Texture } }

/** 可抓取物品的位置、灯光、热气和图案；外形见 prop-models.ts。滚动角度由位移推导，不经过网络。 */
export class Props {
  private items: Item[];
  private scene: THREE.Scene;
  private blank: THREE.Texture;
  private sound: LevelContext['sound'];

  constructor(scene: THREE.Scene, sound: LevelContext['sound']) {
    this.scene = scene; this.sound = sound;
    // 水壶冒的热气往上飘，冰块的冷雾往下沉
    const c = document.createElement('canvas'), g = c.getContext('2d')!;
    c.width = c.height = 64;
    const soft = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    soft.addColorStop(0, '#ffff'); soft.addColorStop(1, '#fff0');
    g.fillStyle = soft; g.fillRect(0, 0, 64, 64);
    const map = new THREE.CanvasTexture(c);
    const puffs = (color: string) => Array.from({ length: 6 }, () => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, color, transparent: true, depthWrite: false }));
      scene.add(s);
      return s;
    });
    const blank = this.blank = symbolTexture(null, '#26303a', '#f4efe6');
    this.items = propSpawns.map((spawn) => {
      const { root, gap, glow, face, paint } = buildProp(spawn), item: Item = { root, gap, last: null, holder: null, glow, paint, dye: 0 };
      if (spawn.kind === 'kettle') item.puffs = puffs('#ffffff');
      if (spawn.kind === 'ice') item.puffs = puffs('#d3f0ff');
      if (face && spawn.kind === 'plate') face.map = symbolTexture(spawn.symbol ?? null, '#26303a', '#f4efe6');
      else if (face) { // 平时空白，透过透镜才有图案
        face.map = blank;
        item.hint = { face, symbol: symbolTexture(spawn.symbol ?? null, '#26303a', '#f4efe6') };
      }
      if (spawn.kind === 'torch') {
        // [原版] 光锥 70°、中心亮斑 7°、射程 100m。灯始终在场景里，只改亮度：灯的数量一变，所有材质都要重新编译，会卡住几秒
        const lamp = item.lamp = new THREE.SpotLight('#fff4dc', 0, 100, 35 * Math.PI / 180, 0.9, 0.5);
        lamp.position.z = -0.2; lamp.target.position.z = -2;
        lamp.castShadow = true; lamp.shadow.mapSize.set(512, 512); lamp.shadow.camera.near = 0.3; lamp.shadow.bias = -0.002;
        root.add(lamp, lamp.target); lamp.shadow.autoUpdate = false;
      }
      root.position.y = -1000; scene.add(root); // 先全部放进场景，开场编译着色器时才会一起编译
      return item;
    });
  }

  /** seeing：正透过透镜看，图案牌显出图案。hidden：不画的物品（自己举在眼前的透镜），0 = 没有 */
  update(views: Map<number, PropView>, seeing: boolean, hidden: number) {
    setGloss(nature.brightness.value * (1 - 0.9 * nature.night.value));
    this.items.forEach((item, i) => {
      if (item.hint) item.hint.face.map = seeing ? item.hint.symbol : this.blank;
      item.root.visible = i + 1 !== hidden;
      const v = views.get(i + 1), { root, lamp, glow } = item;
      if (!v) { if (lamp) { root.position.y = -1000; lamp.intensity = 0; lamp.shadow.autoUpdate = false; } else root.removeFromParent(); item.last = item.holder = null; for (const s of item.puffs ?? []) s.visible = false; return; }
      if (!root.parent) this.scene.add(root);
      if (v.holder && item.holder !== null && v.holder !== item.holder) this.sound(grabSound(), v, 0.5); // 被抓起，或被别人抢走
      if (item.paint && v.dye !== item.dye) { // 笔头染上蘸的颜料
        if (item.holder !== null) this.sound(dipSound(), v, 0.6);
        item.dye = v.dye; item.paint.map = dyeTexture(v.dye); item.paint.color.set(v.dye ? '#ffffff' : BRISTLE);
      }
      item.holder = v.holder;
      root.position.set(v.x, v.y - (v.holder ? 0 : item.gap), v.z); // 碰撞是球，比扁长的外形大，放下时要贴着地面
      item.puffs?.forEach((s, n) => {
        const t = (performance.now() / 2200 + n / 6) % 1, hot = v.kind === 'kettle', spread = 0.05 + t * 0.1;
        const front = hot ? 0.2 : 0;
        s.visible = true;
        s.position.set(v.x - Math.sin(v.yaw) * front + Math.sin(n * 2.4 + t * 2) * spread, v.y + (hot ? 0.08 + t * 0.45 : 0.1 - t * 0.35), v.z - Math.cos(v.yaw) * front + Math.cos(n * 2.4 + t * 2) * spread);
        s.scale.setScalar(0.08 + t * 0.2);
        s.material.opacity = 0.4 * Math.sin(t * Math.PI);
      });
      if (glow) glow.emissiveIntensity = v.on ? 1.6 : 0;
      if (lamp) { lamp.intensity = v.on ? lighting.torch : 0; lamp.shadow.autoUpdate = v.on; }
      if (v.kind !== 'ball') root.rotation.set(v.holder && (v.kind === 'torch' || v.kind === 'radio' || v.kind === 'lens' || v.kind === 'brush') ? v.pitch : 0, v.yaw, 0, 'YXZ');
      else if (item.last && !v.holder) {
        const dx = v.x - item.last.x, dz = v.z - item.last.z, d = Math.hypot(dx, dz);
        if (d > 1e-4 && d < 1) root.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(dz / d, 0, -dx / d), d / v.r));
      }
      item.last = (item.last ?? new THREE.Vector3()).copy(root.position);
    });
  }
}

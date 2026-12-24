import * as THREE from 'three';
import { propSpawns } from '../../../shared/world/map.ts';
import type { PropKind } from '../../../shared/world/props.ts';
import { TILE_SIZE } from '../../../shared/levels/fog-glass/layout.ts';
import { symbolTexture } from '../levels/fog-glass/symbol-art.ts';
import type { PropView } from '../net/session.ts';
import { lighting } from './lighting.ts';

/** 双手捧着小件时，手心离中线多远，按下面画的外形宽度定；球按半径算，不在这里 */
export const GRIP: Record<Exclude<PropKind, 'ball'>, number> = { torch: 0.085, radio: 0.105, kettle: 0.16, ice: 0.145, cloth: 0.13, tile: 0.165 };

interface Item { root: THREE.Object3D; last: THREE.Vector3 | null; puffs?: THREE.Sprite[]; glow?: THREE.MeshLambertMaterial; lamp?: THREE.SpotLight }

/** 画可抓取的物品。滚动角度由位移推导，不经过网络。 */
export class Props {
  private items: Item[];
  private scene: THREE.Scene;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    const dark = new THREE.MeshLambertMaterial({ color: '#26303a' });
    const part = (root: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z); m.castShadow = m.receiveShadow = true;
      root.add(m);
      return m;
    };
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
    this.items = propSpawns.map(({ kind, r, color, symbol }) => {
      const root = new THREE.Group(), main = new THREE.MeshLambertMaterial({ color });
      if (kind === 'ball') {
        part(root, new THREE.SphereGeometry(r, 24, 16), main);
        part(root, new THREE.TorusGeometry(r * 0.985, r * 0.07, 8, 32), dark);
        return { root, last: null };
      }
      if (kind === 'kettle') {
        part(root, new THREE.CylinderGeometry(0.085, 0.125, 0.2, 20), main, 0, -0.04, 0);
        part(root, new THREE.CylinderGeometry(0.05, 0.085, 0.03, 20), dark, 0, 0.075, 0);
        part(root, new THREE.SphereGeometry(0.02, 10, 8), dark, 0, 0.1, 0);
        part(root, new THREE.CylinderGeometry(0.016, 0.03, 0.15, 10).rotateX(-0.8), main, 0, 0.01, -0.15);
        part(root, new THREE.TorusGeometry(0.095, 0.012, 8, 20, Math.PI).rotateY(Math.PI / 2), dark, 0, 0.07, 0);
        return { root, last: null, puffs: puffs('#ffffff') };
      }
      if (kind === 'ice') {
        const ice = new THREE.MeshLambertMaterial({ color, emissive: '#5fb4e6', emissiveIntensity: 0.25, transparent: true, opacity: 0.88, flatShading: true });
        part(root, new THREE.BoxGeometry(0.2, 0.17, 0.2).rotateY(0.3), ice, 0, -0.055, 0);
        part(root, new THREE.BoxGeometry(0.12, 0.1, 0.12).rotateY(-0.5), ice, 0.01, 0.08, 0.01);
        return { root, last: null, puffs: puffs('#d3f0ff') };
      }
      if (kind === 'tile') { // 两面都有图案，且都是正的：拿的人和对面的人看到的一样
        const face = new THREE.MeshLambertMaterial({ map: symbolTexture(symbol ?? null, '#26303a', '#f4efe6') }), size = TILE_SIZE - 0.04;
        part(root, new THREE.BoxGeometry(TILE_SIZE, TILE_SIZE, 0.05), main);
        part(root, new THREE.PlaneGeometry(size, size), face, 0, 0, 0.0265);
        part(root, new THREE.PlaneGeometry(size, size).rotateY(Math.PI), face, 0, 0, -0.0265);
        return { root, last: null };
      }
      if (kind === 'cloth') { // 随手团起来的一块布
        const geo = new THREE.SphereGeometry(0.1, 18, 12), p = geo.getAttribute('position');
        for (let i = 0; i < p.count; i++) {
          const a = Math.atan2(p.getZ(i), p.getX(i)), k = 1.15 + 0.16 * Math.sin(a * 5) + 0.08 * Math.sin(a * 9 + 1);
          p.setXYZ(i, p.getX(i) * k, p.getY(i) * 0.6 - 0.04, p.getZ(i) * k);
        }
        geo.computeVertexNormals();
        part(root, geo, main);
        return { root, last: null };
      }
      const glow = new THREE.MeshLambertMaterial({ color: '#fff6d8', emissive: '#fff1c0', emissiveIntensity: 0 });
      if (kind === 'torch') {
        part(root, new THREE.CylinderGeometry(0.045, 0.045, 0.26, 12).rotateX(Math.PI / 2), main, 0, 0, 0.06);
        part(root, new THREE.CylinderGeometry(0.05, 0.085, 0.1, 16).rotateX(Math.PI / 2), dark, 0, 0, -0.12);
        part(root, new THREE.CircleGeometry(0.075, 16).rotateY(Math.PI), glow, 0, 0, -0.172);
        // [原版] 光锥 70°、中心亮斑 7°、射程 100m。灯始终在场景里，只改亮度：灯的数量一变，所有材质都要重新编译，会卡住几秒
        const lamp = new THREE.SpotLight('#fff4dc', 0, 100, 35 * Math.PI / 180, 0.9, 0.5);
        lamp.position.z = -0.2; lamp.target.position.z = -2;
        lamp.castShadow = true; lamp.shadow.mapSize.set(512, 512); lamp.shadow.camera.near = 0.3; lamp.shadow.bias = -0.002;
        root.add(lamp, lamp.target); root.position.y = -1000; lamp.shadow.autoUpdate = false; this.scene.add(root);
        return { root, last: null, glow, lamp };
      }
      part(root, new THREE.BoxGeometry(0.13, 0.22, 0.07), main);
      part(root, new THREE.CylinderGeometry(0.01, 0.014, 0.18, 8), dark, 0.045, 0.2, 0);
      part(root, new THREE.BoxGeometry(0.09, 0.07, 0.01), dark, 0, -0.04, 0.037);
      glow.color.set('#7a2b20'); glow.emissive.set('#ff3b1f');
      part(root, new THREE.SphereGeometry(0.016, 10, 8), glow, -0.035, 0.115, 0.02);
      return { root, last: null, glow };
    });
  }

  update(views: Map<number, PropView>) {
    this.items.forEach((item, i) => {
      const v = views.get(i + 1), { root, lamp, glow } = item;
      if (!v) { if (lamp) { root.position.y = -1000; lamp.intensity = 0; lamp.shadow.autoUpdate = false; } else root.removeFromParent(); item.last = null; for (const s of item.puffs ?? []) s.visible = false; return; }
      if (!root.parent) this.scene.add(root);
      root.position.set(v.x, v.y, v.z);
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
      if (v.kind !== 'ball') root.rotation.set(v.holder && (v.kind === 'torch' || v.kind === 'radio') ? v.pitch : 0, v.yaw, 0, 'YXZ');
      else if (item.last && !v.holder) {
        const dx = v.x - item.last.x, dz = v.z - item.last.z, d = Math.hypot(dx, dz);
        if (d > 1e-4 && d < 1) root.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(dz / d, 0, -dx / d), d / v.r));
      }
      item.last = root.position.clone();
    });
  }
}

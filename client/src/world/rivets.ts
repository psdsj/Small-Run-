// 铆钉的画面和抓住时的声音：墙上一块圆底板，粗螺栓上挂着一只吊环，一看就是给手抓的。规则见 shared/player/rivet.ts。
import * as THREE from 'three';
import { hangPoint } from '../../../shared/player/rivet.ts';
import { rivets } from '../../../shared/world/map.ts';
import type { LevelContext } from '../levels/level.ts';
import type { View } from '../net/session.ts';
import { lighting } from './lighting.ts';
import { clangSound } from './sounds.ts';

const RING = '#ffc23d', RIM = '#ff6a2b';
const RADIUS = 0.13;                      // 吊环的半径
const RING_GLOW = 1.8, RIM_GLOW = 1, READY_GLOW = 2; // 相对 darkGlow 的亮度；READY_GLOW：准星对着、够得着时再亮几倍
const SWING = 0.5, SWING_SPEED = 9, SWING_DECAY = 1.8; // 抓住和松开时吊环的晃动

interface Item { ring: THREE.Object3D; glow: THREE.MeshLambertMaterial; ready: number; swing: number }

export class Rivets {
  private hanging = new Map<number, number>(); // 玩家 → 挂着的铆钉
  private items: Item[];
  private rim = new THREE.MeshLambertMaterial({ color: RIM, emissive: RIM });
  private sound: LevelContext['sound'];

  constructor(scene: THREE.Scene, sound: LevelContext['sound']) {
    this.sound = sound;
    const dark = new THREE.MeshLambertMaterial({ color: '#26303a' }), steel = new THREE.MeshLambertMaterial({ color: '#c3c7ca' });
    this.items = rivets.map((r) => {
      // 朝前是 +Z，原点是吊环的中心（也就是瞄准的点），离墙 0.08
      const root = new THREE.Group(), ring = new THREE.Group(), glow = new THREE.MeshLambertMaterial({ color: RING, emissive: RING });
      const add = (to: THREE.Object3D, geo: THREE.BufferGeometry, material: THREE.Material, y = 0, z = 0) => { const m = new THREE.Mesh(geo, material); m.position.set(0, y, z); to.add(m); };
      const round = (radius: number, depth: number) => new THREE.CylinderGeometry(radius, radius, depth, 40).rotateX(Math.PI / 2);
      add(root, round(0.27, 0.02), this.rim, 0, -0.07);
      add(root, round(0.235, 0.024), dark, 0, -0.068);
      add(root, round(0.035, 0.13), steel, RADIUS, -0.02);       // 螺栓
      add(root, round(0.055, 0.02), steel, RADIUS, 0.05);        // 挡住吊环的螺帽
      ring.position.y = RADIUS;                                  // 绕着螺栓晃
      add(ring, new THREE.TorusGeometry(RADIUS, 0.024, 14, 48), glow, -RADIUS);
      add(ring, new THREE.TorusGeometry(RADIUS, 0.031, 14, 24, Math.PI * 0.6).rotateZ(Math.PI * 1.2), dark, -RADIUS); // 下半圈缠着防滑的握把
      root.add(ring);
      root.position.set(r.x, r.y, r.z); root.rotation.y = Math.atan2(r.nx, r.nz);
      scene.add(root);
      return { ring, glow, ready: 0, swing: Infinity };
    });
  }

  /** aimed：自己现在按左键就能抓住的那一个，没有则为 -1 */
  update(views: Map<number, View>, aimed: number, dt: number) {
    this.rim.emissiveIntensity = lighting.darkGlow * RIM_GLOW;
    this.items.forEach((item, i) => {
      item.ready += ((i === aimed ? 1 : 0) - item.ready) * (1 - Math.exp(-18 * dt));
      item.glow.emissiveIntensity = lighting.darkGlow * RING_GLOW * (1 + (READY_GLOW - 1) * item.ready);
      item.ring.scale.setScalar(1 + 0.12 * item.ready);
      item.swing += dt;
      item.ring.rotation.z = item.swing < 4 ? SWING * Math.exp(-SWING_DECAY * item.swing) * Math.sin(SWING_SPEED * item.swing) : 0;
    });
    for (const [id, on] of this.hanging) if (!views.get(id)?.hanging) { this.hanging.delete(id); this.items[on].swing = 0; }
    for (const [id, v] of views) {
      if (!v.hanging || this.hanging.has(id) || !rivets.length) continue;
      const on = rivets.reduce((best, r, i) => (gap(r, v) < gap(rivets[best], v) ? i : best), 0);
      this.hanging.set(id, on); this.items[on].swing = 0;
      this.sound(clangSound(), rivets[on], 0.7);
    }
  }
}
const gap = (r: (typeof rivets)[number], v: View) => { const p = hangPoint(r); return Math.hypot(p.x - v.x, p.y - v.y, p.z - v.z); };

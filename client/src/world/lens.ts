// 直筒透镜：拿着它按住左键，举到眼前看。镜筒外全黑、画面放大，这时才看得见图案牌上的图案。
// 只影响自己的画面，不经过服务器；别人看到的是他把镜筒举到眼前。
import type * as THREE from 'three';
import type { PropKind } from '../../../shared/world/props.ts';
import { lookDir } from '../../../shared/player/interact.ts';
import { Btn, eyeHeight } from '../../../shared/player/sim.ts';
import type { View } from '../net/session.ts';

const RAISE = 0.18; // 举起、放下用时（秒）
const ZOOM = 0.55;  // 视野缩到原来的几成

/** 正举在眼前时镜筒中心的位置，否则为 null */
export function lensAtEye(v: View, kind: PropKind) {
  if (kind !== 'lens' || !(v.buttons & Btn.Use)) return null;
  const d = lookDir(v.yaw, v.pitch), out = 0.3; // 从眼睛往前：脸的厚度加镜筒的一半
  return { x: v.x + d.x * out, y: v.y + eyeHeight(v.h) + d.y * out, z: v.z + d.z * out };
}

export class Lens {
  private amount = 0; private fov: number;
  private mask = document.createElement('div');
  private camera: THREE.PerspectiveCamera;

  constructor(camera: THREE.PerspectiveCamera, hud: HTMLElement) {
    this.camera = camera; this.fov = camera.fov;
    this.mask.id = 'lens'; this.mask.hidden = true;
    hud.prepend(this.mask); // 压在画面上、准星和图标下
  }

  /** 正在举起、看着或放下：用第一人称，不画自己的手和镜筒 */
  get raised() { return this.amount > 0; }
  /** 镜筒完全到位才看得见图案，否则举起的过程中能从筒外瞥见 */
  get seeing() { return this.amount === 1; }

  update(active: boolean, dt: number) {
    const before = this.amount;
    this.amount = Math.max(0, Math.min(1, before + (active ? dt : -dt) / RAISE));
    if (this.amount !== before) {
      this.camera.fov = this.fov * (1 - (1 - ZOOM) * this.amount);
      this.camera.updateProjectionMatrix();
      this.mask.hidden = !this.amount;
      this.mask.style.setProperty('--open', String(1 - this.amount));
    }
  }
}

// 默认按键布局取自 Big Walk，见 README「操作」；键盘和鼠标键可以在设置里改，见 bindings.ts。
import { DEV_TOOLS } from '../../../shared/flags.ts';
import { Btn } from '../../../shared/player/sim.ts';
import { type Action, type Bindings, defaultBindings } from './bindings.ts';

const BUTTONS: Partial<Record<Action, number>> = {
  jump: Btn.Jump, crouch: Btn.Crouch, raiseL: Btn.RaiseL, raiseR: Btn.RaiseR, use: Btn.Use, drop: Btn.Drop,
};
// 标准手柄（Xbox / PlayStation）：A 跳 B 蹲 LB 抓 RB 丢 LT/RT 举手
const PAD: Record<number, number> = { 0: Btn.Jump, 1: Btn.Crouch, 4: Btn.Use, 5: Btn.Drop, 6: Btn.RaiseL, 7: Btn.RaiseR };
const PAD_MUTE = 3, PAD_CHAT = 8, PAD_START = 9, PAD_SPRINT = 10, PAD_SIT = 11, PAD_VIEW = 12, PAD_ORBIT = 13, DEADZONE = 0.18;
const LOOK_UP = 1.55, LOOK_DOWN = -80 * Math.PI / 180; // [原版] 最多低头 80°
const STICKY_MS = 2000; // 举手按住这么久就会锁定，再按一次放下
const SENSITIVITY = 0.0022, PAD_LOOK = 3.2;
// 全屏时锁定的键：主键区全部锁住，Ctrl+W/T/N/数字 等才会先交给网页。
// 不锁 Esc（退出全屏、打开菜单）和 Tab、Alt、Win（切换窗口），免得玩家被困在游戏里。
const LOCK_KEYS = [
  ...[...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map((c) => `Key${c}`), ...[...'0123456789'].map((c) => `Digit${c}`),
  'ControlLeft', 'ControlRight', 'ShiftLeft', 'ShiftRight', 'Space', 'Enter', 'Minus', 'Equal',
];
const EDIT_KEYS = new Set(['KeyA', 'KeyC', 'KeyV', 'KeyX', 'KeyY', 'KeyZ', 'Backspace', 'Delete', 'ArrowLeft', 'ArrowRight', 'Home', 'End']);

export class Input {
  yaw = 0; pitch = 0;
  enabled = false;              // 是否在房间里
  sensitivity = 1;              // 视角转动倍率，鼠标和手柄共用
  typing = false;               // 正在打字：不采集键盘
  /** 环绕预览的镜头方向；不为 null 时鼠标只转镜头，人物朝向不变 */
  orbit: { yaw: number; pitch: number } | null = null;
  onToggleView = () => {};
  onToggleOrbit = () => {};
  onZoom = (_steps: number) => {};
  onChat = () => {};
  onMute = () => {};
  onPhoto = () => {};
  onBots = () => {};
  /** 飞行中（仅 DEV_TOOLS）：按 F 切换，按键里带上 Btn.Fly，怎么飞由 sim.ts 决定 */
  flying = false;
  private locked = false; private padActive = false;
  // 按住左 Alt 临时放出鼠标（仅 DEV_TOOLS）。cursor 直到鼠标重新锁定才变回 false，期间照常走动、不弹菜单
  private cursor = false; private altHeld = false;
  private keys = new Set<string>(); // 按住的键，鼠标键也在内
  private bindings = defaultBindings();
  private actions = new Map<string, Action>();
  private tapped = 0;           // 两个 tick 之间按下又松开的键也不能丢
  private sit = false;
  private arms = [{ bit: Btn.RaiseL, point: Btn.Use, since: 0, locked: false }, { bit: Btn.RaiseR, point: Btn.Drop, since: 0, locked: false }];
  private sprint = false;       // 奔跑锁定：按一下奔跑键开始，松开所有移动键才解除
  private pad = { mx: 0, mz: 0, buttons: 0, down: new Set<number>() };
  private canvas: HTMLCanvasElement;
  private onActive: (active: boolean) => void;

  constructor(canvas: HTMLCanvasElement, onActive: (active: boolean) => void) {
    this.canvas = canvas; this.onActive = onActive;
    this.setBindings(this.bindings);
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === canvas;
      if (this.cursor) {
        if (!this.locked) return;
        if (this.altHeld) document.exitPointerLock(); // 还没锁上又按住了
        else this.cursor = false;
        return;
      }
      if (!this.locked) this.padActive = false;
      this.release();
      onActive(this.active);
    });
    window.addEventListener('blur', () => { this.release(); if (this.cursor) this.dropCursor(); }); // Alt+Tab 切走，收不到松开
    window.addEventListener('keydown', (e) => {
      if (!this.active || this.typing || (DEV_TOOLS && /^F[234]$/.test(e.code)) || e.code === 'Escape') return;
      e.preventDefault();
      if (e.repeat) return;
      if (DEV_TOOLS && e.code === 'AltLeft') { this.showCursor(); return; }
      this.press(e.code);
    });
    // 打字时只放行编辑用的组合键。用捕获阶段，因为聊天框会阻止冒泡
    window.addEventListener('keydown', (e) => {
      if (this.active && this.typing && e.ctrlKey && !e.altKey && !EDIT_KEYS.has(e.code)) e.preventDefault();
    }, { capture: true });
    window.addEventListener('keyup', (e) => {
      if (DEV_TOOLS && e.code === 'AltLeft' && this.altHeld) { e.preventDefault(); void this.hideCursor(); } // 不拦下来，浏览器会把焦点移到菜单栏
      this.lift(e.code);
    });
    window.addEventListener('mousemove', (e) => {
      if (!this.locked || Math.abs(e.movementX) > 500 || Math.abs(e.movementY) > 500) return; // 个别浏览器会报异常跳变
      this.look(-e.movementX * SENSITIVITY, -e.movementY * SENSITIVITY);
    });
    window.addEventListener('wheel', (e) => {
      if (!this.locked) return;
      e.preventDefault(); // 蹲着（Ctrl）滚轮会缩放网页
      this.onZoom(Math.sign(e.deltaY));
    }, { passive: false });
    // 中键自动滚动、侧键前进后退
    for (const type of ['mousedown', 'mouseup', 'auxclick'] as const) window.addEventListener(type, (e) => { if (this.locked && e.button) e.preventDefault(); });
    window.addEventListener('mousedown', (e) => {
      if (!this.locked) return;
      if (!this.typing) e.preventDefault(); // 聊天改成左键时，默认行为会让刚打开的聊天框失去焦点
      this.press(`Mouse${e.button}`);
    });
    window.addEventListener('mouseup', (e) => this.lift(`Mouse${e.button}`));
    window.addEventListener('contextmenu', (e) => { if (this.enabled) e.preventDefault(); });
  }

  setBindings(bindings: Bindings) {
    this.release();
    this.bindings = bindings;
    this.actions = new Map(Object.entries(bindings).flatMap(([action, codes]) => codes.map((c) => [c, action as Action] as const)));
  }

  private press(code: string) {
    const action = this.actions.get(code);
    this.keys.add(code);
    if (!action) { if (code === 'KeyB') this.onBots(); if (DEV_TOOLS && code === 'KeyF') this.flying = !this.flying; return; } // 测试功能的键，被玩家占用时让给玩家
    this.tapped |= BUTTONS[action] ?? 0;
    if (action === 'run') this.sprint = true;
    if (action === 'sit') this.sit = !this.sit;
    if (action === 'view') this.onToggleView();
    if (action === 'orbit') this.onToggleOrbit();
    if (action === 'mute') this.onMute();
    if (action === 'chat') this.onChat();
    if (action === 'photo') this.onPhoto();
  }
  private lift(code: string) {
    this.keys.delete(code);
  }

  get active() { return this.enabled && (this.locked || this.cursor || this.padActive); }

  private showCursor() {
    if (!this.locked && !this.cursor) return; // 只用手柄时鼠标本来就没锁
    this.cursor = this.altHeld = true;
    document.exitPointerLock();
  }
  private async hideCursor() {
    this.altHeld = false;
    (document.activeElement as HTMLElement | null)?.blur(); // 刚点过的输入框不能继续吃掉按键
    try { await this.canvas.requestPointerLock(); } catch { /* 见下 */ }
    if (this.cursor && !this.altHeld && document.pointerLockElement !== this.canvas) this.dropCursor(); // 浏览器不让锁：照常弹出菜单，点一下继续
  }
  private dropCursor() {
    this.cursor = this.altHeld = false;
    this.release();
    this.onActive(this.active);
  }


  /**
   * 必须由用户手势触发。Ctrl+W 是"蹲着前进"，但浏览器会用它关闭标签页；
   * 只有全屏 + 键盘锁定能拦下来（Chromium，且需 localhost 或 HTTPS）。
   */
  async lock() {
    const keyboard = (navigator as { keyboard?: { lock?(keys: string[]): Promise<void> } }).keyboard;
    if (keyboard?.lock) {
      try {
        if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
        await keyboard.lock(LOCK_KEYS);
      } catch { /* 用户或系统不允许全屏：退回普通窗口，离开前仍有确认框 */ }
    }
    try { await this.canvas.requestPointerLock(); } catch { /* 刚按过 Esc 时浏览器会短暂拒绝，再点一次即可 */ }
  }

  stop() {
    this.enabled = this.padActive = this.cursor = this.altHeld = this.flying = false;
    this.release();
    if (document.pointerLockElement) document.exitPointerLock();
    if (document.fullscreenElement) void document.exitFullscreen();
  }

  /** 每帧读取手柄。 */
  poll(dt: number) {
    const gp = this.enabled ? navigator.getGamepads().find((g) => g?.connected && g.mapping === 'standard') : null;
    const down = new Set<number>();
    gp?.buttons.forEach((b, i) => { if (b.pressed || b.value > 0.4) down.add(i); });
    const pressed = (i: number) => down.has(i) && !this.pad.down.has(i);
    const start = pressed(PAD_START), confirm = pressed(0), sprint = pressed(PAD_SPRINT), sit = pressed(PAD_SIT);
    this.pad = { mx: 0, mz: 0, buttons: 0, down };
    if (!gp) return;
    if (!this.active) {
      if (start || confirm) { this.padActive = true; this.onActive(true); }
      return;
    }
    if (start) {
      this.padActive = false;
      if (this.locked) document.exitPointerLock();
      this.onActive(false);
      return;
    }
    const stick = (x: number, y: number) => {
      const len = Math.hypot(x, y), k = len < DEADZONE ? 0 : Math.min(1, (len - DEADZONE) / (1 - DEADZONE)) / len;
      return [x * k, y * k];
    };
    const [mx, my] = stick(gp.axes[0], gp.axes[1]), [lx, ly] = stick(gp.axes[2], gp.axes[3]);
    this.pad.mx = mx; this.pad.mz = -my;
    this.look(-lx * Math.abs(lx) * PAD_LOOK * dt, -ly * Math.abs(ly) * PAD_LOOK * 0.75 * dt);
    for (const i of down) this.pad.buttons |= PAD[i] ?? 0;
    if (pressed(PAD_VIEW)) this.onToggleView();
    if (pressed(PAD_ORBIT)) this.onToggleOrbit();
    if (pressed(PAD_MUTE)) this.onMute();
    if (pressed(PAD_CHAT)) this.onChat();
    if (sprint) this.sprint = true;
    if (sit) this.sit = !this.sit;
  }

  sample() {
    const on = (action: Action) => (this.bindings[action].some((code) => this.keys.has(code)) ? 1 : 0);
    const mx = on('right') - on('left') + this.pad.mx, mz = on('forward') - on('back') + this.pad.mz;
    let buttons = this.tapped | this.pad.buttons;
    for (const k of this.keys) buttons |= BUTTONS[this.actions.get(k)!] ?? 0;
    this.tapped = 0;
    buttons = this.holdArms(buttons);
    if (mx || mz || buttons & Btn.Jump) this.sit = false;
    // 看按键而不是合成后的方向：左右换向时两个键会短暂同时按住、互相抵消，不算停下
    const moving = on('forward') || on('back') || on('left') || on('right') || this.pad.mx || this.pad.mz;
    this.sprint = !!moving && (this.sprint || !!on('run')); // 先按住奔跑键再走也算
    if (this.sprint) buttons |= Btn.Run;
    if (this.sit) buttons |= Btn.Sit;
    if (this.flying) buttons |= Btn.Fly;
    return { buttons, mx, mz, yaw: this.yaw, pitch: this.pitch };
  }

  /** 左右手：raised 按着才举，locked 松开也举着。progress：离锁定还有多远，0–1 */
  get armStates() {
    const now = performance.now();
    return this.arms.map((a) => ({
      state: a.locked ? 'locked' : a.since && a.since !== Infinity ? 'raised' : null,
      progress: a.since ? Math.max(0, Math.min(1, (now - a.since) / STICKY_MS)) : 0,
    }));
  }

  /** [原版] 举手按久了会锁定，腾出手指；再按一次解除。 */
  private holdArms(buttons: number) {
    const now = performance.now();
    for (const a of this.arms) {
      const down = (buttons & a.bit) !== 0;
      if (down && !a.since) {
        a.since = now;
        if (a.locked) { a.locked = false; a.since = Infinity; } // 这一下只用于解锁
      } else if (down && !a.locked && a.since !== Infinity && buttons & a.point) a.since = now; // 侧平举不算举手，放开后重新计时
      else if (down && now - a.since > STICKY_MS) a.locked = true;
      if (a.since === Infinity) buttons &= ~a.bit;
      if (!down) a.since = 0;
      if (a.locked) buttons |= a.bit;
    }
    return buttons;
  }

  private look(dYaw: number, dPitch: number) {
    const view = this.orbit ?? this;
    dYaw *= this.sensitivity; dPitch *= this.sensitivity;
    view.yaw = (view.yaw + dYaw) % (Math.PI * 2);
    view.pitch = Math.max(LOOK_DOWN, Math.min(LOOK_UP, view.pitch + dPitch));
  }
  /** 清空按住的键；锁定的手臂保留。 */
  release() { this.keys.clear(); this.tapped = 0; this.sprint = false; }
}

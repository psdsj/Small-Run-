import * as THREE from 'three';
import { LONG_PRESS, pickDoorButton, pickLevel, pickTarget, pickTurnstile, WINDUP } from '../../shared/player/interact.ts';
import { inDark, propSpawns, radioRoomAt, roomAt, shutGates, solidsNear, useDoors } from '../../shared/world/map.ts';
import { probe } from '../../shared/world/solid.ts';
import { terrainHeight, type Environment, environmentAt, environments } from '../../shared/world/terrain.ts';
import { Btn, carryPoint, eyeHeight } from '../../shared/player/sim.ts';
import { pickRivet } from '../../shared/player/rivet.ts';
import { hears, isRadio } from '../../shared/world/props.ts';
import { reachOut } from '../../shared/world/ball.ts';
import { MAX_CHAT, type RosterEntry, type ServerMsg } from '../../shared/protocol.ts';
import { ballAt, useBrush } from '../../shared/player/paint.ts';
import { dyeOf, type Look } from '../../shared/world/dyes.ts';
import { DEV_TOOLS } from '../../shared/flags.ts';
import { copyImage, createAlbum, printPhoto, savePhoto } from './album.ts';
import { createDevTools } from './dev-tools.ts';
import { createWorldMap } from './world-map.ts';
import { log, logError, logWarning } from './log.ts';
import { createLogPanel } from './log-panel.ts';
import { Avatar } from './player/avatar.ts';
import { createLevelViews } from './levels/index.ts';
import type { LevelContext } from './levels/level.ts';
import { DyeBooth } from './world/dye-booth.ts';
import { LevelHall } from './world/level-hall.ts';
import { Lens } from './world/lens.ts';
import { GRIP } from './world/prop-models.ts';
import { Props } from './world/props.ts';
import { Hatches } from './world/hatch.ts';
import { Rivets } from './world/rivets.ts';
import { PuzzleRooms } from './world/puzzle-room.ts';
import { Turnstiles } from './world/turnstile.ts';
import { Input } from './player/input.ts';
import { createSettings } from './settings.ts';
import { createSoundPanel } from './sound-preview.ts';
import { paintSound, previews, shutterSound } from './world/sounds.ts';
import { hearSteps, stepPreviews } from './world/steps.ts';
import { createVolumePanel } from './world/volume-tuning.ts';
import { setUsualVolumes } from './world/volumes.ts';
import { Net } from './net/net.ts';
import { announcePage } from './net/presence.ts';
import { Session, type View } from './net/session.ts';
import { type MicState, Voice } from './net/voice.ts';
import { createPost } from './env/post.ts';
import { createWorld } from './world/world.ts';
import { createLightPanel } from './world/light-tuning.ts';
import { setUsualLights } from './world/lighting.ts';
import { onSave, saved, setUsual } from './tuning-panel.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('view');
const params = new URLSearchParams(location.search);
if (DEV_TOOLS) createLogPanel(); // 放在最前面，后面初始化时的警告和错误才记得到
const dev = DEV_TOOLS ? createDevTools() : null, viewTime = DEV_TOOLS ? createLightPanel(dev!.lights) : null;

// ---------- 渲染 ----------
// 画布不要透明通道：枝叶边缘的半透明像素否则会透出网页底色。抗锯齿在 post 自己的画布里做
const context = canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'high-performance' }) ?? undefined;
const renderer = new THREE.WebGLRenderer({ canvas, context });
renderer.shadowMap.enabled = true;
renderer.setClearColor('#b4cfe0');
renderer.toneMapping = THREE.NeutralToneMapping; // 压住天空和雪的高光，同时保持角色与道具的原色
const world = createWorld(renderer), { scene, follow, setTime, setQuality } = world, post = createPost(renderer);
const camera = new THREE.PerspectiveCamera(72, 1, 0.05, 2600);
function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);

// 画质：自动时从高开始，帧率不够就降一档
const QUALITY = ['低', '中', '高'];
const savedQuality = localStorage.getItem('quality');
let autoQuality = savedQuality === null, quality = autoQuality ? 2 : Math.max(0, Math.min(2, Number(savedQuality) || 0)), slow = 0;
function applyQuality() {
  renderer.setPixelRatio(Math.min(devicePixelRatio, [0.8, 1, 1.5][quality]));
  setQuality(quality); post.setQuality(quality); resize();
  $('quality').textContent = `画质：${autoQuality ? `自动（${QUALITY[quality]}）` : QUALITY[quality]}`;
}
$('quality').onclick = () => { // 自动 → 高 → 中 → 低 → 自动
  if (autoQuality) { autoQuality = false; quality = 2; } else if (quality) quality--; else { autoQuality = true; quality = 2; }
  if (autoQuality) localStorage.removeItem('quality'); else localStorage.setItem('quality', String(quality));
  applyQuality();
};
/** 连续 4 秒低于 40 帧就降一档。切到后台再回来的那种长帧不算。 */
function watchFrames(dt: number) {
  if (!autoQuality || !quality || dt > 0.2) return;
  slow = fps < 40 ? slow + dt : 0;
  if (slow > 4) { slow = 0; quality--; applyQuality(); logWarning(`帧率不足 40，画质自动降到${QUALITY[quality]}`); }
}
applyQuality();

// ---------- 状态 ----------
let fps = 60;
let net: Net | null = null, session: Session | null = null, roster: RosterEntry[] = [];
let thirdPerson = false, zoom = 3.5, cameraDistance = 0;
const voice = new Voice((to, data) => net?.send({ t: 'rtc', to, data }));
const sound: LevelContext['sound'] = (samples, at, volume) => voice.playAt(samples, at, volume);
const props = new Props(scene, sound), turnstiles = new Turnstiles(scene), doors = new PuzzleRooms(scene, (samples, at, volume) => voice.playAt(samples, at, volume, true));
const booth = new DyeBooth(scene, (on) => { if (session) avatars.get(session.id)?.avatar.reflect(on); });
const hall = new LevelHall(scene, sound);
useDoors(doors.state);
const lifts = new Hatches(scene, doors.state, sound), rivetViews = new Rivets(scene, sound);
const lens = new Lens(camera, $('hud'));
const levels = createLevelViews({ scene, send: (msg) => net?.send(msg), sound, tuning: dev?.tuning ?? null, gm: dev?.gm ?? null, balance: dev?.balance ?? null });
if (DEV_TOOLS) createSoundPanel(dev!.sounds, { 通用: previews, 脚步: stepPreviews, ...Object.fromEntries(levels.flatMap((l) => (l.sounds ? [[l.sounds.title, l.sounds.list]] : []))) }, (samples, distance) => voice.preview(samples, distance));
const volumePanel = DEV_TOOLS ? createVolumePanel(dev!.volumes, [previews, stepPreviews, ...levels.flatMap((l) => (l.sounds ? [l.sounds.list] : []))], (samples) => voice.preview(samples, 1), () => voice.previewClick()) : null;
let tunable = false, entering = false; // entering：刚连上，还没收到门的状态
let invite: string | null = null, fresh = false, ice: unknown[] = [];
const avatars = new Map<number, { avatar: Avatar; key: string }>();

const input = new Input(canvas, (active) => {
  settings.close(); album.close(active);
  $('pause').hidden = active; // 没进房间时菜单一直开着
  if (!active && session) void album.refresh(); // 菜单上要堆出最新的几张相片
});
const settings = createSettings(input), album = createAlbum();
input.onMute = () => voice.toggleMute();
const hasBots = () => roster.some((p) => p.bot);
function toggleBots() {
  net?.send({ t: 'bots', on: !hasBots() });
}
if (DEV_TOOLS) onSave((panel, values) => net?.send({ t: 'save-tuning', panel, values }));
if (DEV_TOOLS) { input.onBots = toggleBots; dev!.bots.onclick = toggleBots; }
function setView(third: boolean, orbit: boolean) {
  if (third && !thirdPerson) cameraDistance = 0; // 从眼睛处平滑拉远
  thirdPerson = third;
  input.orbit = orbit ? { yaw: input.yaw + Math.PI - 0.5, pitch: -0.15 } : null; // 先从斜前方看
  $('crosshair').hidden = orbit;
}
input.onToggleView = () => setView(!thirdPerson, false);
input.onToggleOrbit = () => setView(true, !input.orbit);
input.onZoom = (steps) => { zoom = Math.max(1.2, Math.min(8, zoom * 1.15 ** steps)); };

// ---------- 截图：只拍画面、不带界面，印成带白边的相片，存进相册并复制到剪贴板 ----------
// 画布的内容只在刚画完的那一刻读得到，所以由主循环在画完后取图；
// 剪贴板却要在按键的当下调用，于是先把"还没取到的图"交给它，等取到了浏览器再写进去。
let shot: ((image: Blob | null) => void) | null = null;
input.onPhoto = () => {
  if (shot || !session || !world.ready) return;
  const image = new Promise<Blob>((resolve, reject) => { shot = (b) => (b ? resolve(b) : reject(new Error('画面读不出来'))); });
  copyImage(image).then(() => log('截图已复制到剪贴板'), (e: Error) => logWarning(`截图没能复制到剪贴板：${e.message}`));
  image.then(savePhoto).then(() => log('截图已存进相册'), (e: Error) => logError(`截图没能存进相册：${e.message}`));
  voice.playHere(shutterSound(), 0.5);
  const flash = $('flash');
  flash.classList.remove('on'); void flash.offsetWidth; flash.classList.add('on'); // 连拍时动画要从头再来
};

// ---------- 前往其他环境 ----------
let here: Environment | null = null;
for (const [to, e] of environments.entries()) {
  const b = document.createElement('button'), about = document.createElement('small');
  b.type = 'button'; b.dataset.env = e.id; about.textContent = e.about;
  b.append(e.name, about);
  b.onclick = () => { net?.send({ t: 'travel', to }); input.lock(); };
  $('places').append(b);
}
/** 到了新环境：面向最好看的方向，并在菜单里标出来 */
function noticePlace(x: number) {
  const e = environmentAt(x);
  if (e === here) return;
  log(`来到${e.name}`);
  if (here) { input.yaw = e.spawn.yaw; input.pitch = 0; cameraDistance = 0; }
  here = e;
  for (const b of $('places').children as HTMLCollectionOf<HTMLElement>) b.setAttribute('aria-current', String(b.dataset.env === e.id));
}

// ---------- 文字聊天：Enter 打开，Enter 发送 ----------
const chat = $<HTMLInputElement>('chat');
chat.maxLength = MAX_CHAT;
function closeChat() { input.typing = false; chat.hidden = true; chat.value = ''; chat.blur(); }
input.onChat = () => { input.release(); input.typing = true; chat.hidden = false; chat.focus(); };
chat.onblur = closeChat;
chat.onkeydown = (e) => {
  e.stopPropagation(); // 否则这次回车会冒泡到游戏输入，立刻又打开聊天框
  if (e.isComposing) return; // 输入法选词时的回车
  if (e.key === 'Enter') { e.preventDefault(); if (chat.value.trim()) net?.send({ t: 'chat', text: chat.value }); closeChat(); }
  if (e.key === 'Escape') closeChat();
};
function showChat(id: number, text: string) {
  avatars.get(id)?.avatar.say(text);
  // [原版] 拿着对讲机打字，其他拿着对讲机的人也能收到
  const views = session?.views, mine = session && views?.get(session.id), theirs = views?.get(id);
  const to = propSpawns[-(mine?.holding ?? 0) - 1], from = propSpawns[-(theirs?.holding ?? 0) - 1];
  if (id !== session?.id && to && from && hears(from, to)) text = `${roster.find((p) => p.id === id)?.name ?? ''}：${text}`;
  else if (id !== session?.id) return;
  $('said').textContent = text; $('said').hidden = false; clearTimeout(saidTimer); saidTimer = window.setTimeout(() => { $('said').hidden = true; }, 3000);
}
let saidTimer = 0;

// ---------- 还没进房间时的菜单：起名字、开始游戏 ----------
const nameInput = $<HTMLInputElement>('name'), codeInput = $<HTMLInputElement>('code');
nameInput.value = localStorage.getItem('name') ?? '';
codeInput.value = params.get('room')?.toUpperCase() ?? '';

const ERRORS = {
  version: '游戏已更新，请刷新页面。', 'no-room': '没有这个房间，请检查房间码。', full: '房间已满（最多 12 人）。',
  'bad-request': '无法加入，请刷新页面再试。', replaced: '你已在另一个窗口中进入该房间。', unreachable: '连不上服务器，请稍后再试。',
};

let starting = false;
function setBusy(busy: boolean) { for (const id of ['create', 'join']) $<HTMLButtonElement>(id).disabled = busy; }

async function start(room: string | null) {
  if (net || starting) return;
  starting = true;
  localStorage.setItem('name', nameInput.value);
  $('error').textContent = '';
  setBusy(true);
  $('error').textContent = voice.mic === 'pending' ? '请允许使用麦克风，这样朋友才能听到你。' : '';
  await voice.start();
  $('error').textContent = '';
  starting = false;
  log(room ? `正在加入房间 ${room.toUpperCase()}` : '正在创建房间');
  net = new Net({ name: nameInput.value }, room, {
    message: onMessage,
    lost: () => { $('offline').hidden = false; logWarning('连接断开，正在重连'); },
    closed: (reason) => { (reason === 'unreachable' ? logError : logWarning)(`连接结束：${ERRORS[reason]}`); toLobby(ERRORS[reason]); },
  }, (DEV_TOOLS || import.meta.env.DEV) && Number(params.get('lag')) || 0);
}

function toLobby(error = '') {
  net?.close();
  net = null; session = null; roster = []; here = null;
  for (const a of avatars.values()) a.avatar.dispose();
  avatars.clear();
  doors.receive([], false); lifts.receive([], false);
  props.update(new Map(), false, 0);
  voice.stop();
  input.stop();
  settings.close(); album.close(true);
  setView(false, false);
  $('hud').hidden = true;
  $('pause').hidden = false; $('pause').dataset.mode = 'lobby';
  void album.refresh();
  if (DEV_TOOLS) { dev!.close(); worldMap!.close(); }
  $('error').textContent = error;
  setBusy(false);
}

// 开始游戏：填了朋友的房间码（邀请链接会自动填上）就进那一间，没填就新开一间
$('create').onclick = () => { const code = codeInput.value.trim(); void start(code.length === 4 ? code : null); };
void album.refresh(); // 一打开就是菜单，右边要堆出相片
$('join-form').onsubmit = (e) => {
  e.preventDefault();
  const code = codeInput.value.trim();
  if (code.length === 4) start(code); else $('error').textContent = '请输入 4 位房间码。';
};
$('edge-note').hidden = !navigator.userAgent.includes('Edg/');
$('resume').onclick = () => input.lock();
canvas.onclick = () => { if (session && !input.active) input.lock(); };
$('leave').onclick = () => { log('离开房间'); history.replaceState(null, '', location.pathname); codeInput.value = ''; toLobby(); }; // 房间码清掉，再点“开始游戏”是新开一间
$('copy').onclick = async () => {
  // 本机或局域网 http 地址换成局域网 https 地址：别人才打得开，也才能用麦克风
  const local = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(location.hostname);
  const link = local && invite ? `${invite}/${location.search}` : location.href;
  try { await navigator.clipboard.writeText(link); $('copy').textContent = '已复制'; }
  catch { prompt('复制这个链接发给朋友：', link); } // 局域网 http 下没有剪贴板权限
  setTimeout(() => { $('copy').textContent = '复制邀请链接'; }, 1500);
};
if (DEV_TOOLS) addEventListener('keydown', (e) => {
  if (e.code !== 'F2' || e.altKey || !session) return;
  e.preventDefault();
  if (dev!.toggle(tunable)) document.exitPointerLock(); // 放出鼠标来拖滑块；点画面可继续走动，面板留着
});
// 大地图：和调参面板一样放出鼠标；关上时回到游戏
const worldMap = DEV_TOOLS ? createWorldMap({
  send: (msg) => net?.send(msg),
  me: () => { const me = session?.views.get(session.id); return me ? { x: me.x, z: me.z, yaw: input.yaw } : null; },
  resume: () => input.lock(),
}) : null;
if (DEV_TOOLS) addEventListener('keydown', (e) => {
  if (e.code !== 'F4' || e.altKey || !session) return;
  e.preventDefault();
  if (worldMap!.toggle()) document.exitPointerLock(); else input.lock();
});
if (DEV_TOOLS) addEventListener('keydown', (e) => { if (e.code === 'F3') { e.preventDefault(); dev!.debug.hidden = !dev!.debug.hidden; } });

function onMessage(msg: ServerMsg) {
  if (msg.t === 'welcome') {
    const first = !session;
    log(`${first ? '进入' : '重新连上'}房间 ${msg.room}，玩家编号 ${msg.id}`);
    fresh = entering = true;
    ice = msg.ice; tunable = msg.tunable; invite = msg.invite;
    session = new Session(msg.id, (c) => net?.send({ t: 'c', c }));
    $('room-code').textContent = msg.room;
    $('offline').hidden = true;
    if (first) {
      const url = new URL(location.href);
      url.searchParams.set('room', msg.room);
      history.replaceState(null, '', url);
      codeInput.value = msg.room;
      input.enabled = true;
      $('pause').dataset.mode = 'room';
      $('hud').hidden = $('pause').hidden = false;
      void album.refresh(); // 浏览器不让锁鼠标时会停在菜单上
      input.lock();
    }
  } else if (msg.t === 'roster') {
    if (!fresh) { hearPaint(roster, msg.players); logRoster(roster, msg.players); }
    roster = msg.players;
    if (DEV_TOOLS) dev!.bots.textContent = hasBots() ? '移走模拟玩家' : '放入模拟玩家';
    const others = roster.filter((p) => p.id !== session?.id && !p.bot).map((p) => p.id); // 模拟玩家不说话，不建语音连接
    if (fresh) { fresh = false; voice.joined(others, ice); } else voice.keepOnly(new Set(others));
    const mine = roster.find((p) => p.id === session?.id);
    if (mine) $('hud').style.setProperty('--mine', headColor(mine.look));
    $('roster').replaceChildren(...roster.map((p) => {
      const li = document.createElement('li'), dot = document.createElement('i');
      dot.style.background = headColor(p.look);
      li.dataset.id = String(p.id);
      li.append(dot, p.name + (p.id === session?.id ? '（你）' : ''));
      return li;
    }));
  } else if (msg.t === 'rtc') void voice.receive(msg.from, msg.data as never);
  else if (msg.t === 'chat') showChat(msg.id, msg.text);
  else if (msg.t === 'doors') { doors.receive(msg.shut, !entering); }
  else if (msg.t === 'hatches') { lifts.receive(msg.open, !entering); entering = false; }
  else if (msg.t === 'defaults') { setUsualLights(msg.values.lights); setUsualVolumes(msg.values.sounds); if (DEV_TOOLS) { setUsual(msg.values); volumePanel!.refresh(); } }
  else if (msg.t === 'saved') { if (DEV_TOOLS) { saved(msg.panel, msg.ok); if (msg.ok) log(`参数已保存：${msg.panel}`); else logError(`参数没有保存：${msg.panel}`); } }
  else if (msg.t === 'notes') { if (DEV_TOOLS) worldMap!.receive(msg.notes); }
  else if (msg.t === 'spin') turnstiles.spin(msg.door);
  else if (msg.t === 'warp') hall.press(msg.level);
  else if (msg.t === 's') {
    doors.state.tilts.forEach((_, i) => doors.state.setTilt(i, msg.tilt[i * 3], msg.tilt[i * 3 + 1], msg.tilt[i * 3 + 2])); // 先于快照：重放按键时要用
    session?.onSnapshot(msg);
  }
  else if (msg.t !== 'error' && msg.t !== 'pong') for (const l of levels) l.receive(msg);
}

function logRoster(before: RosterEntry[], after: RosterEntry[]) {
  for (const p of after) if (!before.some((q) => q.id === p.id)) log(`${p.name} 进入房间`);
  for (const p of before) if (!after.some((q) => q.id === p.id)) log(`${p.name} 离开房间`);
}

/** 名单上的圆点、举手图标的颜色跟着头走 */
const headColor = (look: Look) => dyeOf(look[0]).colors[0];
/** 谁身上哪个球换了颜色，就从那里发出刷颜料的声音 */
function hearPaint(before: RosterEntry[], after: RosterEntry[]) {
  for (const p of after) {
    const old = before.find((q) => q.id === p.id), v = session?.views.get(p.id);
    if (old && v) p.look.forEach((dye, part) => { if (dye !== old.look[part]) sound(paintSound(), ballAt(v, part), 0.6); });
  }
}

// Ctrl+W（蹲着前进）在非全屏时会触发关闭标签页，至少先弹出确认
addEventListener('beforeunload', (e) => { if (session) e.preventDefault(); });
announcePage();

// ---------- 主循环 ----------
const NO_LOOK: Look = [0, 0, 0];
const NOTHING = { r: 0, grip: 0, cloth: false, lens: false, shift: { x: 0, y: 0, z: 0 } };
function heldBy(v: View) {
  if (v.holding >= 0) return NOTHING;
  const { r, kind } = propSpawns[-v.holding - 1], at = carryPoint(v, r, kind !== 'ball'), got = reachOut(v, at, r);
  return { shift: { x: got.x - at.x, y: got.y - at.y, z: got.z - at.z }, r, grip: kind === 'ball' ? 0 : GRIP[kind], cloth: kind === 'cloth', lens: kind === 'lens' };
}
function updateVoice(me: View) {
  const s = session!, here = roomAt(me.x, me.y, me.z), sameRoom = (p: { x: number; y: number; z: number }) => roomAt(p.x, p.y, p.z) === here;
  const speakers = new Map([...s.views].filter(([id]) => id !== s.id).map(([id, v]) => [id, { x: v.x, y: v.y + eyeHeight(v.h), z: v.z, yaw: v.yaw, sealed: !sameRoom(v) }]));
  // 信号能到的对讲机才出声（有的解谜房连信号也屏蔽）；出声的那台要和我在同一个空间，我才听得到
  const all = [...s.props.values()].filter((p) => isRadio(p.kind)), signal = (p: { x: number; y: number; z: number }) => radioRoomAt(p.x, p.y, p.z);
  voice.update({
    ears: { x: me.x, y: me.y + eyeHeight(me.h), z: me.z, yaw: input.yaw },
    speakers,
    channels: all.filter((p) => p.on).map((live) => {
      const from = propSpawns[live.id - 1];
      return {
        net: from.net ?? '', speaker: live.holder === s.id ? -1 : live.holder,
        outlets: all.filter((p) => hears(from, propSpawns[p.id - 1]) && signal(p) === signal(live) && sameRoom(p)).map((p) => ({ x: p.x, y: p.y, z: p.z, mine: p.holder === s.id })),
      };
    }),
  });
  for (const li of $('roster').children as HTMLCollectionOf<HTMLElement>) {
    const id = Number(li.dataset.id);
    li.classList.toggle('talking', (id === s.id ? voice.myLevel : voice.level(id)) > 0.08);
  }
  if ($('mic').dataset.state === voice.mic) return;
  $('mic').dataset.state = voice.mic;
  $('mic').ariaLabel = MIC[voice.mic];
  // 图标说不清为什么不能用，原因写在菜单里
  $('mic-note').hidden = voice.mic !== 'denied' && voice.mic !== 'insecure';
  $('mic-note').textContent = MIC[voice.mic];
}
const MIC: Record<MicState, string> = {
  on: '麦克风已开', muted: '麦克风已静音', pending: '', denied: '没有可用的麦克风，只能听。请检查设备和浏览器的麦克风权限，再刷新页面。', insecure: '当前网址不能用麦克风，请用 https 链接打开。',
};

const armIcons = [[$('arm-left'), $('side-left')], [$('arm-right'), $('side-right')]];
/** 举手图标在左右上角；边举边指（侧平举）时换成屏幕两侧的横向图标 */
function showArms(me: View) {
  for (const [i, { state, progress }] of input.armStates.entries()) {
    const side = !me.holding && me.buttons & (i ? Btn.Drop : Btn.Use) ? 1 : 0;
    for (const [pose, icon] of armIcons[i].entries()) {
      const next = pose === side ? state : null;
      if (next === 'raised') icon.style.setProperty('--p', String(progress));
      if (icon.dataset.state === (next ?? undefined)) continue;
      icon.classList.toggle('pop', next === 'locked' && icon.dataset.state === 'raised'); // 刚锁定才弹，从侧平举换回来不弹
      if (next) icon.dataset.state = next; else delete icon.dataset.state;
      icon.ariaLabel = `${i ? '右' : '左'}手${pose ? '侧平举' : '举起'}${next === 'locked' ? '，已锁定' : ''}`;
    }
  }
}

let windup = 0;
/** 蓄力条 */
function updateWindup(me: View, dt: number) {
  windup = me.holding < 0 && me.buttons & Btn.Drop ? Math.min(WINDUP, windup + dt) : 0;
  $('windup').hidden = windup < LONG_PRESS;
  $('windup').style.setProperty('--p', String(windup / WINDUP));
}

function syncAvatars(views: Map<number, View>, dt: number, night: number) {
  for (const [id, a] of avatars) if (!views.has(id)) { a.avatar.dispose(); avatars.delete(id); }
  // 谁踩在谁头上（被抱着的也算）
  const under = new Map<number, { id: number; x: number; z: number }>(), loaded = new Set<number>();
  for (const [id, v] of views) for (const [other, o] of views) {
    if (id === other || (v.held ? v.held !== other : !v.grounded || Math.abs(v.y - o.y - o.h) > 0.05 || Math.hypot(v.x - o.x, v.z - o.z) > 0.4)) continue;
    loaded.add(other);
    if (!v.held) under.set(id, { id: other, x: o.x, z: o.z }); // 被抱着的要按实际移动来倒
  }
  for (const [id, view] of views) {
    const info = roster.find((p) => p.id === id);
    if (!info) continue;
    const key = info.name;
    let a = avatars.get(id);
    if (a && a.key !== key) { a.avatar.dispose(); a = undefined; }
    if (!a) {
      a = { avatar: new Avatar(info.name, info.bot), key };
      avatars.set(id, a);
      scene.add(a.avatar.root);
    }
    a.avatar.setLook(info.look);
    const self = id === session!.id;
    a.avatar.update(view, dt, self && (!thirdPerson || lens.raised) ? camera : null, self && lens.raised,
      heldBy(view),
      self ? voice.myLevel : voice.level(id), night, under.get(id) ?? null, loaded.has(id));
    hearSteps(sound, view, a.avatar.stepped, a.avatar.landed, a.avatar.stroked);
  }
}

const blocked = (p: THREE.Vector3) => p.y < terrainHeight(p.x, p.z) + 0.2
  || [...solidsNear(p.x, p.z), ...shutGates()].some((s) => { const c = probe(s, p.x, p.z); return c.dist < 0.2 && p.y > s.y0 - 0.2 && p.y < c.top + 0.2; });

const look = new THREE.Vector3(), eye = new THREE.Vector3();
function placeCamera(v: View, dt: number) {
  const { yaw, pitch } = input.orbit ?? input;
  camera.rotation.set(pitch, yaw, 0, 'YXZ');
  camera.getWorldDirection(look);
  eye.set(v.x, v.y + eyeHeight(v.h), v.z);
  if (!thirdPerson || lens.raised) { camera.position.copy(eye); return; }
  eye.y += input.orbit ? -0.35 : 0.25; // 环绕时对准身体，否则从头顶上方越过去
  let d = 0;
  while (d < zoom && !blocked(camera.position.copy(eye).addScaledVector(look, -d - 0.15))) d += 0.15;
  d = Math.min(d, zoom);
  // 被挡住时立刻拉近，其余时候平滑移动
  cameraDistance = Math.min(d, cameraDistance + (d - cameraDistance) * (1 - Math.exp(-12 * dt)));
  camera.position.copy(eye).addScaledVector(look, -cameraDistance);
}

// 右下角的帧率、丢包率、延迟
let frames = 0, statsAt = performance.now();
function showStats(now: number) {
  frames++;
  if (now - statsAt < 1000) return;
  const { loss } = voice, latency = net?.latency ?? null;
  $('stats').textContent = `帧率 ${Math.round(frames * 1000 / (now - statsAt))}   丢包 ${loss === null ? '—' : `${(loss * 100).toFixed(1)}%`}   延迟 ${latency === null ? '—' : `${Math.round(latency)} ms`}`;
  frames = 0; statsAt = now;
  void voice.sampleLoss();
}

let last = performance.now(), idle = 0, debugAt = 0;
renderer.setAnimationLoop((now) => { // 用浏览器给的帧时刻；回调实际执行的时刻有早有晚，会让动作抖动
  const dt = Math.max(0, Math.min(0.25, (now - last) / 1000));
  last = now;
  fps += (1 / Math.max(dt, 0.001) - fps) * 0.05;
  watchFrames(dt);
  showStats(now);
  input.poll(dt);
  if (session) session.update(dt, () => input.sample(), input);
  const me = session?.views.get(session.id);
  if (session && me) {
    noticePlace(me.x);
    const dark = inDark(me.x, me.y + eyeHeight(me.h), me.z), night = setTime(DEV_TOOLS ? viewTime!(session.day) : session.day, dark);
    lens.update(!input.orbit && heldBy(me).lens && !!(me.buttons & Btn.Use), dt);
    syncAvatars(session.views, dt, night);
    for (const l of levels) l.update(dt, night, { dark, me, players: [...session.views.values()], isOpen: (i) => doors.state.isOpen(i), lift: (i) => lifts.lift(i), tilts: doors.state.tilts });
    turnstiles.update(dt); doors.update(dt); lifts.update(dt);
    const rivet = !me.hanging && !me.holding && !me.held ? pickRivet({ x: me.x, y: me.y + eyeHeight(me.h), z: me.z }, input.yaw, input.pitch) : -1;
    rivetViews.update(session.views, rivet, dt); booth.update(camera, quality); hall.update(dt);
    props.update(session.props, lens.seeing, lens.raised ? -me.holding : 0);
    const others = [...session.views].map(([id, v]) => ({ ...v, id }));
    const inHand = session.props.get(-me.holding);
    const button = pickDoorButton(me, input.yaw, input.pitch);
    const eye = { ...me, id: session.id, yaw: input.yaw, pitch: input.pitch }, held = inHand?.kind ?? null;
    $('crosshair').classList.toggle('target', !me.hanging && (rivet >= 0
      || levels.some((l) => l.canUse(eye, held))
      || (!me.holding && pickTarget(eye, eye.yaw, eye.pitch, others, session.props.values()) !== 0)
      || (held === 'brush' && !!useBrush(eye, eye.pitch, inHand!.dye, others.map((p) => ({ ...p, look: roster.find((q) => q.id === p.id)?.look ?? NO_LOOK }))))
      || (button >= 0 && !doors.moving(button))
      || (!me.held && (pickTurnstile(me, input.yaw, input.pitch) >= 0 || pickLevel(me, input.yaw, input.pitch) >= 0))));
    placeCamera(me, dt);
    updateVoice(me);
    updateWindup(me, dt);
    showArms(me);
    for (const [id, a] of avatars) a.avatar.showTag(camera.position, id === session.id);
    follow(me, camera);
  } else {
    lens.update(false, dt);
    idle += dt * 0.05;
    setTime(0.25);
    camera.position.set(Math.sin(idle) * 34, 15, Math.cos(idle) * 34);
    camera.lookAt(0, 2, 0);
    follow({ x: 0, y: 0, z: 0 }, camera);
  }
  if (DEV_TOOLS && session && me && !dev!.debug.hidden && now > debugAt) {
    debugAt = now + 200;
    dev!.debug.textContent = `帧率 ${fps.toFixed(0)}   延迟 ${net!.rtt.toFixed(0)} ms   未确认指令 ${session.pendingCount}\n`
      + `位置 ${me.x.toFixed(2)} ${me.y.toFixed(2)} ${me.z.toFixed(2)}\n`
      + `预测修正 ${session.correction.toFixed(4)} m（最大 ${session.maxCorrection.toFixed(4)}）`;
  }
  if (world.ready) post.render(scene, camera); else renderer.clear(); // 着色器还在编译，先露出一片天色
  if (shot) { const take = shot; shot = null; printPhoto(canvas).toBlob(take); }
});

// 供自动化测试读取
/** 画面中央一带没有被该玩家身体挡住的比例 */
function clearView(id: number) {
  const ray = new THREE.Raycaster(), body = avatars.get(id)!.avatar.root, at = new THREE.Vector2();
  let clear = 0;
  body.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.computeBoundingSphere(); }); // 四肢的顶点一直在变
  for (let i = 0; i < 81; i++) {
    ray.setFromCamera(at.set((i % 9 - 4) / 8, (Math.floor(i / 9) - 4) / 8), camera);
    const seen = ray.intersectObject(body).some(({ object: o }) => o instanceof THREE.Mesh && o.material.colorWrite);
    if (!seen) clear++;
  }
  return clear / 81;
}
if (import.meta.env.DEV) Object.assign(window, { __game: { get session() { return session; }, get net() { return net; }, input, voice, camera, lens, levels, turnstiles, doors, clearView, renderer, draw: post.render, scene, follow, setTime, get quality() { return quality; } } });

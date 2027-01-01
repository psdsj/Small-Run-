// 大地图预览（仅 DEV_TOOLS，F4）：各环境的俯视图，可以插图钉、写一句想在这里改什么，右键传送过去看实景。
// 还可以选一关、按原大小把它的轮廓摆到地图上（按住 R 旋转），表示想把这一关搬到那里；只是示意，和图钉存在一起。
// 图钉存在服务器的 docs/world-notes.json，见 shared/notes.ts。地图直接从 shared/ 的地形和 Solid 数据画出来，所以和能碰到的东西一致。
import { levels } from '../../shared/levels/index.ts';
import { LEVEL_IDS, type LevelId } from '../../shared/levels/sites.ts';
import { MAX_NOTE_TEXT, type Note, NOTE_REACH } from '../../shared/notes.ts';
import type { ClientMsg } from '../../shared/protocol.ts';
import { solids } from '../../shared/world/map.ts';
import { PALETTE, type Solid } from '../../shared/world/solid.ts';
import { type Environment, environmentAt, environments, levelSite, terrainHeight, WATER } from '../../shared/world/terrain.ts';

const INK = '#26303a', PAPER = '#f4efe6', ACCENT = '#e4572e';
/** 地形图每米画几个像素 */
const DETAIL = 2;
/** 按住 R 时关卡轮廓每秒转多少度 */
const TURN_SPEED = 90;
/** 等高线的间隔（米） */
const CONTOUR = 2;

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const SHALLOW = rgb('#6fb3b0'), DEEP = rgb('#0f4a5c'), SAND = rgb('#d9c79a'), GRASS = rgb('#86a85c'), STONE = rgb('#8d8a84'), FLOOR = rgb(PALETTE.floor);
const blend = (a: number[], b: number[], t: number) => a.map((v, i) => v + (b[i] - v) * Math.max(0, Math.min(1, t)));

/** 一个环境的地形：水深、沙滩、草地、陡坡上的岩石，加上西北来的光和等高线 */
function paintTerrain(e: Environment) {
  const { grid } = e, n = grid.half * 2 * DETAIL, canvas = document.createElement('canvas');
  canvas.width = canvas.height = n;
  const ctx = canvas.getContext('2d')!, image = ctx.createImageData(n, n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = (i + 0.5) / DETAIL - grid.half, z = (j + 0.5) / DETAIL - grid.half, h = grid.at(x, z);
    const gx = (grid.at(x + 1, z) - grid.at(x - 1, z)) / 2, gz = (grid.at(x, z + 1) - grid.at(x, z - 1)) / 2;
    let c: number[];
    if (e.id === 'levels') c = FLOOR;
    else if (h < WATER) c = blend(SHALLOW, DEEP, (WATER - h) / 4);
    else {
      c = blend(blend(SAND, GRASS, (h - 0.6) / 0.4), STONE, (Math.hypot(gx, gz) - 0.55) / 0.3);
      c = c.map((v) => v * (1 + Math.max(-0.3, Math.min(0.3, (-gx - gz) * 0.3))));
      const level = Math.floor(h / CONTOUR);
      if (level !== Math.floor(grid.at(x + 1 / DETAIL, z) / CONTOUR) || level !== Math.floor(grid.at(x, z + 1 / DETAIL) / CONTOUR)) c = c.map((v) => v * 0.78);
    }
    image.data.set([c[0], c[1], c[2], 255], (j * n + i) * 4);
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

interface Options {
  send(msg: ClientMsg): void;
  /** 自己在哪（世界坐标）；还没进房间返回 null */
  me(): { x: number; z: number; yaw: number } | null;
  /** 地图关上了，回到游戏 */
  resume(): void;
}

export function createWorldMap(o: Options) {
  const root = document.createElement('div'), canvas = document.createElement('canvas'), bar = document.createElement('div'), readout = document.createElement('span');
  const list = document.createElement('ol'), editor = document.createElement('form'), field = document.createElement('input'), remove = document.createElement('button'), hint = document.createElement('small');
  root.id = 'world-map'; root.hidden = true; bar.className = 'bar'; editor.className = 'editor'; editor.hidden = true;
  field.maxLength = MAX_NOTE_TEXT; field.placeholder = '想在这里改什么';
  remove.type = 'button'; remove.textContent = '删除';
  const turn = document.createElement('button'); turn.type = 'button'; turn.textContent = '转 90°';
  const ok = document.createElement('button'); ok.textContent = '确定';
  editor.append(field, turn, ok, remove);
  hint.textContent = '左键点空地插图钉 · 点图钉改字、拖图钉挪位置 · 点“摆 …”把那一关的轮廓摆到地图上，按住 R 旋转（加 Shift 反转） · 右键传送过去 · 滚轮缩放、拖动平移 · F4 关闭';
  const tabs = environments.map((e) => {
    const b = document.createElement('button');
    b.type = 'button'; b.onclick = () => { show(e); };
    bar.append(b);
    return b;
  });
  // 摆关卡：点一下，轮廓跟着鼠标走，再点地图放下；已经摆过的是挪位置
  const placers = LEVEL_IDS.map((level) => {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = `摆 ${level}`;
    b.onclick = () => { closeEditor(); placing = placing?.level === level ? null : { level, angle: notes.find((n) => n.level === level)?.angle ?? 0 }; refreshList(); redraw(); };
    bar.append(b);
    return b;
  });
  bar.append(readout);
  root.append(canvas, bar, list, editor, hint);
  document.body.append(root);
  const ctx = canvas.getContext('2d')!;

  let notes: Note[] = [], env = environments[0], scale = 4, cx = 0, cz = 0, queued = false, timer = 0, shown = false;
  /** 正在改的图钉：id 为 0 是还没存的新图钉 */
  let editing: Note | null = null;
  /** 正要摆下去的关卡，轮廓跟着鼠标 */
  let placing: { level: LevelId; angle: number } | null = null;
  const mouse = { x: 0, z: 0 };
  const terrains = new Map<string, HTMLCanvasElement>(), views = new Map<string, { scale: number; cx: number; cz: number }>();
  // 矮的先画，高的压在上面
  const mine = new Map(environments.map((e) => [e.id, solids.filter((s) => environmentAt(s.x) === e).sort((a, b) => a.y1 - b.y1)]));
  /** 头顶上的东西（屋顶、门楣）：只描边，不挡住底下 */
  const overhead = new Set(solids.filter((s) => !s.tree && !s.rock && s.y0 > terrainHeight(s.x, s.z) + 1.7));

  /** 各关自己的实体，矮的在前 */
  const prints = new Map(levels.map((l) => [l.id, [...l.solids].sort((a, b) => a.y1 - b.y1)]));

  const here = () => notes.filter((n) => n.env === env.id);
  const toScreen = (x: number, z: number) => [canvas.clientWidth / 2 + (x - cx) * scale, canvas.clientHeight / 2 + (z - cz) * scale] as const;
  const toLocal = (px: number, py: number) => [cx + (px - canvas.clientWidth / 2) / scale, cz + (py - canvas.clientHeight / 2) / scale] as const;
  const redraw = () => { if (!queued && !root.hidden) { queued = true; requestAnimationFrame(() => { queued = false; draw(); }); } };

  function show(e: Environment) {
    closeEditor();
    if (shown) views.set(env.id, { scale, cx, cz }); // 各环境记着自己上次看到哪
    env = e; shown = true;
    const old = views.get(e.id);
    if (old) ({ scale, cx, cz } = old);
    else { scale = Math.min(innerWidth - 320, innerHeight - 120) / (e.grid.half * 2); cx = cz = 0; }
    refreshList(); redraw();
  }

  function refreshList() {
    tabs.forEach((b, i) => {
      const count = notes.filter((n) => n.env === environments[i].id).length;
      b.textContent = environments[i].name + (count ? ` ${count}` : ''); b.ariaPressed = String(environments[i] === env);
    });
    placers.forEach((b, i) => { b.ariaPressed = String(placing?.level === LEVEL_IDS[i]); });
    list.replaceChildren(...here().map((n) => {
      const li = document.createElement('li'), b = document.createElement('button');
      b.type = 'button'; b.textContent = `${n.id}　${title(n)}`;
      b.onclick = () => { cx = n.x; cz = n.z; openEditor(n); redraw(); };
      li.append(b);
      return li;
    }));
  }

  const title = (n: Note) => [n.level && `【${n.level}】`, n.text].filter(Boolean).join(' ');
  /** ox、oz：画在哪个原点的坐标系里 */
  function shape(s: Solid, ox = env.x, oz = 0) {
    ctx.beginPath();
    if (s.kind === 'cyl') ctx.arc(s.x - ox, s.z - oz, s.hx, 0, Math.PI * 2);
    else {
      // 本地的 +X 在世界里是 (cos, -sin)，见 solid.ts 的 probe
      const x = s.x - ox, z = s.z - oz, ax = s.cos * s.hx, az = -s.sin * s.hx, bx = s.sin * s.hz, bz = s.cos * s.hz;
      ctx.moveTo(x - ax - bx, z - az - bz); ctx.lineTo(x + ax - bx, z + az - bz); ctx.lineTo(x + ax + bx, z + az + bz); ctx.lineTo(x - ax + bx, z - az + bz); ctx.closePath();
    }
  }
  /** 一关按原大小画在 (x, z)：原点是正门那面墙的中点，绕它转。调用时单位是米 */
  function footprint(level: LevelId, x: number, z: number, angle: number, ghost: boolean) {
    const site = levelSite(level);
    ctx.save(); ctx.translate(x, z); ctx.rotate(angle * Math.PI / 180);
    ctx.globalAlpha = ghost ? 0.45 : 0.75; ctx.lineWidth = 1 / scale;
    for (const s of prints.get(level)!) {
      shape(s, site.x, site.z);
      if (overhead.has(s)) { ctx.strokeStyle = '#26303a55'; ctx.stroke(); continue; }
      ctx.fillStyle = s.glass ? '#bfe3f2' : s.color || '#a9a29a'; ctx.fill();
    }
    // 正门朝哪边：门线外的一个箭头
    ctx.globalAlpha = 1; ctx.fillStyle = ACCENT;
    ctx.beginPath(); ctx.moveTo(0, -3.2); ctx.lineTo(1.3, -1); ctx.lineTo(-1.3, -1); ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  function draw() {
    const w = canvas.clientWidth, h = canvas.clientHeight, dpr = devicePixelRatio;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = env.id === 'levels' ? PALETTE.floor : '#0f4a5c'; ctx.fillRect(0, 0, w, h);
    const [ox, oy] = toScreen(0, 0), half = env.grid.half;
    ctx.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * ox, dpr * oy); // 之后的单位是米，原点在环境中心
    let terrain = terrains.get(env.id);
    if (!terrain) terrains.set(env.id, terrain = paintTerrain(env));
    ctx.imageSmoothingEnabled = scale < DETAIL * 3;
    ctx.drawImage(terrain, -half, -half, half * 2, half * 2);

    ctx.lineWidth = 1 / scale;
    for (const s of mine.get(env.id)!) {
      if (s.tree) { // 树冠比树干大得多
        ctx.beginPath(); ctx.arc(s.x - env.x, s.z, s.tree === 'fir' ? 1.6 : 2.3, 0, Math.PI * 2);
        ctx.fillStyle = s.tree === 'fir' ? '#3f6b4599' : '#5c8a4199'; ctx.fill();
        continue;
      }
      shape(s);
      if (overhead.has(s)) { ctx.strokeStyle = '#26303a55'; ctx.stroke(); continue; }
      ctx.fillStyle = s.glass ? '#bfe3f2aa' : s.color || '#a9a29a'; ctx.fill();
      ctx.strokeStyle = '#26303a88'; ctx.stroke();
    }

    for (const n of here()) if (n.level) { const at = editing && editing.id === n.id ? editing : n; footprint(n.level, at.x, at.z, at.angle ?? 0, false); }
    if (placing) footprint(placing.level, mouse.x, mouse.z, placing.angle, true);

    // 网格：格子在屏幕上至少 70 像素宽
    const step = [5, 10, 20, 50, 100].find((m) => m * scale >= 70) ?? 200, [x0, z0] = toLocal(0, 0), [x1, z1] = toLocal(w, h);
    ctx.strokeStyle = '#26303a2e'; ctx.beginPath();
    for (let x = Math.ceil(x0 / step) * step; x < x1; x += step) { ctx.moveTo(x, z0); ctx.lineTo(x, z1); }
    for (let z = Math.ceil(z0 / step) * step; z < z1; z += step) { ctx.moveTo(x0, z); ctx.lineTo(x1, z); }
    ctx.stroke();
    if (Number.isFinite(env.edge)) { // 走到这里为止
      ctx.strokeStyle = ACCENT; ctx.setLineDash([6 / scale, 6 / scale]); ctx.strokeRect(-env.edge, -env.edge, env.edge * 2, env.edge * 2); ctx.setLineDash([]);
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); // 之后的单位是屏幕像素
    ctx.font = '12px system-ui, "Microsoft YaHei", sans-serif'; ctx.textBaseline = 'middle';
    const label = (text: string, x: number, y: number, back = '#f4efe6d9', front = INK) => {
      const wide = ctx.measureText(text).width + 10;
      ctx.fillStyle = back; ctx.fillRect(x, y - 10, wide, 20); ctx.fillStyle = front; ctx.fillText(text, x + 5, y + 1);
    };
    ctx.fillStyle = '#26303a99';
    for (let x = Math.ceil(x0 / step) * step; x < x1; x += step) ctx.fillText(String(x), toScreen(x, 0)[0] + 3, 52);
    for (let z = Math.ceil(z0 / step) * step; z < z1; z += step) ctx.fillText(String(z), 4, toScreen(0, z)[1] - 8);
    if (env.id === 'levels') for (const l of levels) { const site = levelSite(l.id), [x, y] = toScreen(site.x - env.x, site.z - 4); label(l.id, x - ctx.measureText(l.id).width / 2 - 5, y); }

    const me = o.me();
    if (me && environmentAt(me.x) === env) { // 自己：尖头朝着面对的方向
      const [x, y] = toScreen(me.x - env.x, me.z);
      ctx.save(); ctx.translate(x, y); ctx.rotate(-me.yaw);
      ctx.beginPath(); ctx.moveTo(0, -11); ctx.lineTo(7, 8); ctx.lineTo(0, 4); ctx.lineTo(-7, 8); ctx.closePath();
      ctx.fillStyle = '#fff'; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 2; ctx.stroke();
      ctx.restore();
    }
    const pins = here();
    if (editing && !editing.id) pins.push(editing);
    for (const n of pins) {
      const at = editing && editing.id === n.id ? editing : n, [x, y] = toScreen(at.x, at.z), chosen = at === editing;
      ctx.beginPath(); ctx.arc(x, y, 11, 0, Math.PI * 2);
      ctx.fillStyle = ACCENT; ctx.fill(); ctx.strokeStyle = chosen ? INK : '#fff'; ctx.lineWidth = 2; ctx.stroke();
      ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.fillText(n.id ? String(n.id) : '+', x, y + 1); ctx.textAlign = 'left';
      const text = title(n);
      if (text && !chosen) label(text.length > 26 ? `${text.slice(0, 26)}…` : text, x + 15, y);
    }
  }

  function openEditor(n: Note) {
    editing = { ...n };
    field.value = n.text; remove.hidden = !n.id; turn.hidden = !n.level; editor.hidden = false;
    const [x, y] = toScreen(n.x, n.z);
    editor.style.left = `${Math.max(8, Math.min(innerWidth - 460, x + 16))}px`; editor.style.top = `${Math.max(56, Math.min(innerHeight - 60, y - 18))}px`;
    field.focus(); field.select();
    redraw();
  }
  function closeEditor() { editing = null; editor.hidden = true; redraw(); }
  /** 存下正在改的图钉；新图钉没写字就当没插 */
  function commit() {
    if (!editing) return;
    const text = field.value.trim(), { id, env: at, x, z, level, angle } = editing;
    if (text || level) o.send({ t: 'note', id, note: { id, env: at, x, z, text, ...(level && { level, angle }) } });
    closeEditor();
  }
  editor.onsubmit = (e) => { e.preventDefault(); commit(); };
  turn.onclick = () => { if (editing) editing.angle = ((editing.angle ?? 0) + 90) % 360; redraw(); field.focus(); }; // 确定时一起存
  // 摆关卡时：按住 R 顺时针转，加 Shift 反过来转，松开就停；Esc 不摆了。焦点可能在按钮上也可能不在，所以挂在 window 上
  let spin = 0, spunAt = 0;
  function spinning(now: number) {
    if (!spin || !placing || root.hidden) { spin = 0; return; }
    placing.angle = (placing.angle + spin * TURN_SPEED * Math.min(0.1, (now - spunAt) / 1000) + 360) % 360; spunAt = now;
    draw();
    requestAnimationFrame(spinning);
  }
  addEventListener('keydown', (e) => {
    if (root.hidden || !placing || e.isComposing) return;
    if (e.code === 'KeyR') { if (!spin) { spunAt = performance.now(); requestAnimationFrame(spinning); } spin = e.shiftKey ? -1 : 1; }
    else if (e.code === 'Escape') { placing = null; refreshList(); redraw(); }
    else return;
    e.preventDefault(); e.stopPropagation();
  }, { capture: true });
  // 也要在捕获阶段听：焦点在“摆 …”按钮上时，松开的事件会被下面那段拦在地图里，传不到 window
  addEventListener('keyup', (e) => { if (e.code === 'KeyR') spin = 0; }, { capture: true });
  addEventListener('blur', () => { spin = 0; }); // 切走窗口收不到松开
  // 在这里打的字、按的键都不是给游戏的
  for (const type of ['keydown', 'keyup', 'keypress'] as const) root.addEventListener(type, (e) => { if (e.code !== 'F4') e.stopPropagation(); });

  // ---------- 鼠标 ----------
  let drag: { x: number; y: number; pin: Note | null; moved: boolean } | null = null;
  const pinAt = (px: number, py: number) => here().findLast((n) => { const [x, y] = toScreen(n.x, n.z); return Math.hypot(px - x, py - y) < 14; }) ?? null;
  const reach = (v: number) => Math.round(Math.max(-NOTE_REACH, Math.min(NOTE_REACH, v)) * 10) / 10;
  canvas.onpointerdown = (e) => {
    if (e.button !== 0) return;
    if (editing) { commit(); return; } // 点别处等于确定
    if (placing) { // 放下：这一关已经摆过就是挪过来，写的话留着
      const [x, z] = toLocal(e.offsetX, e.offsetY), old = notes.find((n) => n.level === placing!.level), id = old?.id ?? 0;
      o.send({ t: 'note', id, note: { id, env: env.id, x: reach(x), z: reach(z), text: old?.text ?? '', level: placing.level, angle: Math.round(placing.angle) % 360 } });
      placing = null; refreshList(); redraw();
      return;
    }
    canvas.setPointerCapture(e.pointerId);
    drag = { x: e.offsetX, y: e.offsetY, pin: pinAt(e.offsetX, e.offsetY), moved: false };
  };
  canvas.onpointermove = (e) => {
    const [x, z] = toLocal(e.offsetX, e.offsetY);
    readout.textContent = `x ${x.toFixed(1)}　z ${z.toFixed(1)}　高 ${terrainHeight(env.x + Math.max(-env.grid.half, Math.min(env.grid.half, x)), z).toFixed(1)}`;
    canvas.style.cursor = drag?.moved ? 'grabbing' : pinAt(e.offsetX, e.offsetY) ? 'pointer' : 'crosshair';
    mouse.x = x; mouse.z = z;
    if (placing) redraw();
    if (!drag) return;
    if (!drag.moved && Math.hypot(e.offsetX - drag.x, e.offsetY - drag.y) < 5) return;
    if (drag.pin) { if (!drag.moved) editing = { ...drag.pin }; editing!.x = reach(x); editing!.z = reach(z); } // 借 editing 把拖到一半的位置画出来
    else { cx -= (e.offsetX - drag.x) / scale; cz -= (e.offsetY - drag.y) / scale; drag.x = e.offsetX; drag.y = e.offsetY; }
    drag.moved = true;
    redraw();
  };
  canvas.onpointerup = (e) => {
    const d = drag; drag = null;
    if (!d || e.button !== 0) return;
    const [x, z] = toLocal(e.offsetX, e.offsetY);
    if (d.pin && d.moved) { const { id } = d.pin; o.send({ t: 'note', id, note: { ...d.pin, x: reach(x), z: reach(z) } }); editing = null; redraw(); }
    else if (d.pin) openEditor(d.pin);
    else if (!d.moved) openEditor({ id: 0, env: env.id, x: reach(x), z: reach(z), text: '' });
  };
  canvas.onpointercancel = () => { if (drag?.pin) editing = null; drag = null; redraw(); };
  canvas.oncontextmenu = (e) => {
    e.preventDefault();
    const [x, z] = toLocal(e.offsetX, e.offsetY);
    o.send({ t: 'goto', x: env.x + x, z });
    close(); o.resume();
  };
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (editing) return;
    const [x, z] = toLocal(e.offsetX, e.offsetY), next = Math.max(0.5, Math.min(80, scale * Math.exp(-e.deltaY * 0.0015)));
    // 鼠标指着的地方不动
    cx = x - (x - cx) * scale / next; cz = z - (z - cz) * scale / next; scale = next;
    redraw();
  }, { passive: false });
  addEventListener('resize', redraw);

  function close() {
    if (root.hidden) return;
    closeEditor(); drag = null; placing = null;
    root.hidden = true; clearInterval(timer);
  }
  return {
    /** 开或关，返回是否开着。打开时显示自己所在的环境 */
    toggle() {
      if (!root.hidden) { close(); return false; }
      root.hidden = false;
      const me = o.me();
      show(me ? environmentAt(me.x) : env);
      timer = window.setInterval(redraw, 500); // 自己的位置会变
      return true;
    },
    close,
    receive(next: Note[]) { notes = next; refreshList(); redraw(); },
  };
}

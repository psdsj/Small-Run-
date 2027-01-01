// 相册：截图存在本机浏览器的 IndexedDB 里，不经过服务器，换浏览器或清除网站数据就没了。Esc 菜单的右半边堆着最新的几张，点进去看全部。
const STORE = 'photos';
export const MAX_PHOTOS = 100; // 一张 PNG 有几 MB，留太多会占满浏览器给的空间；满了先删最旧的

interface Photo { id: number; time: number; image: Blob }

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

let opening: Promise<IDBDatabase> | null = null;
const database = () => (opening ??= new Promise<IDBDatabase>((resolve, reject) => {
  const r = indexedDB.open('album', 1);
  r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id', autoIncrement: true });
  r.onsuccess = () => resolve(r.result);
  r.onerror = () => reject(r.error);
}));
/** 在一次事务里做一件事，事务提交了才算完成 */
async function store<T>(mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T>) {
  const tx = (await database()).transaction(STORE, mode), request = work(tx.objectStore(STORE));
  return new Promise<T>((resolve, reject) => {
    tx.oncomplete = () => resolve(request.result);
    tx.onerror = tx.onabort = () => reject(tx.error ?? new Error('相册写不进去'));
  });
}

/** 编号从小到大就是从旧到新：超出上限时该删哪几张 */
export const overflow = (ids: number[], max = MAX_PHOTOS) => ids.slice(0, Math.max(0, ids.length - max));

/** 相片的尺寸：画面最长边缩到 1920 以内，四周留一圈一样宽的白边，要宽到缩成小图也看得清。edge：白边有多宽 */
export function photoSize(width: number, height: number) {
  const k = Math.min(1, 1920 / Math.max(width, height)), w = Math.round(width * k), h = Math.round(height * k), edge = Math.round(Math.min(w, h) * 0.09);
  return { w, h, edge };
}
/** 把刚画完的游戏画面印成一张带白边的相片。要在画完的同一刻调用，过后画布就读不到内容了 */
export function printPhoto(view: HTMLCanvasElement) {
  const { w, h, edge } = photoSize(view.width, view.height), paper = document.createElement('canvas'), pen = paper.getContext('2d')!;
  paper.width = w + edge * 2; paper.height = h + edge * 2;
  pen.fillStyle = '#fff'; pen.fillRect(0, 0, paper.width, paper.height);
  pen.imageSmoothingQuality = 'high'; pen.drawImage(view, edge, edge, w, h);
  pen.strokeStyle = '#26303a2e'; pen.strokeRect(edge - 0.5, edge - 0.5, w + 1, h + 1); // 画面压进相纸的那道浅印
  return paper;
}

export async function savePhoto(image: Blob) {
  await store('readwrite', (s) => s.add({ time: Date.now(), image }));
  const ids = await store('readonly', (s) => s.getAllKeys()) as number[];
  for (const id of overflow(ids)) await store('readwrite', (s) => s.delete(id));
}

/**
 * 把图片放进剪贴板。浏览器只在 https 或 localhost、页面有焦点、用户刚操作过时才允许，
 * 所以要在按键或点击的当下调用；图还没准备好就传 Promise，浏览器会等它。
 */
export function copyImage(image: Blob | Promise<Blob>): Promise<void> {
  if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') return Promise.reject(new Error('浏览器不允许，需要用 https 或 localhost 打开'));
  try { return navigator.clipboard.write([new ClipboardItem({ 'image/png': image })]); } catch (e) { return Promise.reject(e instanceof Error ? e : new Error(String(e))); }
}

/** 下载时的文件名：BigWalk-20270101-093005.png */
export function fileName(time: number) {
  const d = new Date(time), two = (n: number) => String(n).padStart(2, '0');
  return `BigWalk-${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}.png`;
}

// 菜单上堆着的相片：第几张往哪挪（占那半边宽、高的百分之几）、歪多少度。写死而不是随机，每次打开菜单才不会变样
const PILE = [[2, 3, -4], [-17, -13, 8], [15, 11, -10], [-12, 16, 13], [19, -15, 5], [-21, 2, -15]];

export function createAlbum() {
  const panes = { list: $('album-list'), photo: $('photo') }; // 按钮都只有图案，名字写在 index.html 的 aria-label 里
  const picture = $<HTMLImageElement>('photo-now'), sides = [$('photo-prev'), $('photo-next')];
  let turning = false;
  let urls = new Map<number, string>(), photos: Photo[] = [], current: Photo | null = null, view: keyof typeof panes = 'list';

  function show(next: typeof view) {
    view = next;
    $('menu').hidden = true; $('album').hidden = false;
    for (const [name, pane] of Object.entries(panes)) pane.hidden = name !== view;
    $('album-back').focus();
  }
  /** 列表里排在 current 前面（by = -1，更新的）或后面（by = 1，更早的）的那一张 */
  const beside = (by: number) => (current ? photos[photos.indexOf(current) + by] : undefined);
  /** 两侧探出来的上一张、下一张；到头了就不显示 */
  function showSides() {
    sides.forEach((b, i) => {
      const p = beside(i ? 1 : -1);
      b.hidden = !p;
      if (p) b.querySelector('img')!.src = urls.get(p.id)!;
    });
  }
  function enlarge(photo: Photo) { current = photo; picture.src = urls.get(photo.id)!; showSides(); show('photo'); }
  /**
   * 换到上一张或下一张：点中的那张从侧边移到正中、压到最上面并变清楚，
   * 原来的主相片同时退到另一侧、被压在下面并变虚，正好落在那一侧相片的位置上。
   * 两张的终点都从样式里读（另一侧相片和主相片现在的摆法），所以动画结束后换成真正的内容时不会跳。
   * 点中的那张一离开侧边，再往后的一张就在它原来的位置上显出来，不等动画结束。
   */
  function turn(by: number) {
    const to = beside(by);
    if (!to || turning) return;
    const chosen = sides[by > 0 ? 1 : 0], other = sides[by > 0 ? 0 : 1];
    const centre = getComputedStyle(picture), aside = getComputedStyle(other);
    const timing = { duration: 420, easing: 'cubic-bezier(.3, .8, .3, 1)', fill: 'forwards' as const };
    turning = true;
    chosen.style.zIndex = '2'; // 主相片是 1
    // 再往后的那一张：先用一个替身摆在这一侧，动画结束时真正的按钮换上同一张，替身拿掉
    const after = photos[photos.indexOf(current!) + by * 2], standIn = after ? chosen.cloneNode(true) as HTMLElement : null;
    if (standIn) {
      standIn.removeAttribute('id'); standIn.style.zIndex = ''; standIn.style.pointerEvents = 'none';
      standIn.querySelector('img')!.src = urls.get(after.id)!;
      panes.photo.querySelector('#photo-stage')!.prepend(standIn); // 排在最前面，垫在所有相片底下
      standIn.animate({ opacity: [0, 1] }, { duration: timing.duration * 0.6, easing: 'ease-out' });
    }
    const moves = [
      chosen.animate({ translate: centre.translate, rotate: centre.rotate, filter: 'blur(0px) brightness(1)' }, timing),
      picture.animate({ translate: aside.translate, rotate: aside.rotate, filter: aside.filter }, timing),
      other.animate({ opacity: 0 }, timing), // 原来垫在另一侧的那张让出位置
    ];
    void Promise.all(moves.map((m) => m.finished)).then(() => {
      current = to; picture.src = urls.get(to.id)!; showSides();
      for (const m of moves) m.cancel();
      chosen.style.zIndex = '';
      standIn?.remove();
      turning = false;
    });
  }
  sides.forEach((b, i) => { b.onclick = () => turn(i ? 1 : -1); });
  /** 一张相片做成的按钮，点了放大 */
  function print(p: Photo) {
    const b = document.createElement('button'), img = document.createElement('img');
    b.type = 'button'; b.ariaLabel = new Date(p.time).toLocaleString();
    img.loading = 'lazy'; img.alt = ''; img.src = urls.get(p.id)!;
    b.append(img);
    return b;
  }
  function release() { for (const url of urls.values()) URL.revokeObjectURL(url); urls.clear(); } // 图都很大，不看了就放掉
  async function refresh() {
    try { photos = (await store('readonly', (s) => s.getAll()) as Photo[]).reverse(); } catch { photos = []; } // 新的在前
    release();
    urls = new Map(photos.map((p) => [p.id, URL.createObjectURL(p.image)]));
    // 菜单右边：最新的几张堆在一起，点哪张都是打开整本相册
    $('recent').replaceChildren(...photos.slice(0, PILE.length).map((p, i) => {
      const b = print(p);
      const [x, y, tilt] = PILE[i];
      b.style.setProperty('--i', String(i)); b.style.setProperty('--x', `${x}%`); b.style.setProperty('--y', `${y}%`); b.style.setProperty('--tilt', `${tilt}deg`);
      b.onclick = () => show('list');
      return b;
    }));
    $('photos').replaceChildren(...photos.map((p) => { const b = print(p); b.onclick = () => enlarge(p); return b; }));
    $<HTMLButtonElement>('photos-clear').disabled = !photos.length;
  }

  $('photos-clear').onclick = async () => {
    if (!confirm(`删除全部 ${photos.length} 张相片？删了找不回来。`)) return;
    await store('readwrite', (s) => s.clear());
    await refresh();
  };
  $('photo-save').onclick = () => {
    if (!current) return;
    const a = document.createElement('a');
    a.href = urls.get(current.id)!; a.download = fileName(current.time);
    a.click();
  };
  $('photo-delete').onclick = async () => {
    if (!current || !confirm('删除这张相片？删了找不回来。')) return;
    await store('readwrite', (s) => s.delete(current!.id));
    current = null;
    await refresh(); show('list');
  };

  /** 退一层：放大 → 列表 → 菜单 */
  function back() { if (view === 'photo') show('list'); else close(); }
  /** 回到菜单。leave：连菜单也关了，相片都很大，不看了就放掉 */
  function close(leave = false) {
    if (!$('album').hidden) { $('album').hidden = true; $('menu').hidden = false; $('resume').focus(); }
    if (!leave) return;
    release(); $('recent').replaceChildren(); $('photos').replaceChildren(); picture.removeAttribute('src'); current = null;
  }
  $('album-back').onclick = back;
  addEventListener('keydown', (e) => {
    if ($('album').hidden || $('pause').hidden) return;
    if (e.code === 'Escape') back();
    if (view === 'photo' && (e.code === 'ArrowLeft' || e.code === 'ArrowRight')) turn(e.code === 'ArrowLeft' ? -1 : 1);
  });
  return { refresh, close };
}

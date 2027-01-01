// 大地图（F4）在 world-map.ts。
// 测试功能的界面：调参面板（F2，里面分光强、第一关参数、第二关 GM、第三关参数、音效音量、音效预览几页）、网络信息、模拟玩家按钮。只在 DEV_TOOLS 为 true 时创建，所以不写在 index.html 里。
const $ = (id: string) => document.getElementById(id)!;

export function createDevTools() {
  const panel = document.createElement('div'), title = document.createElement('b'), tabs = document.createElement('div');
  const tuning = document.createElement('div'), gm = document.createElement('div'), balance = document.createElement('div'), lights = document.createElement('div'), volumes = document.createElement('div'), sounds = document.createElement('div'), debug = document.createElement('pre'), bots = document.createElement('button');
  panel.id = 'dev-panel'; panel.className = 'tuning'; tabs.className = 'tabs'; debug.id = 'debug'; bots.id = 'bots';
  title.textContent = '调参 · F2 关闭 · 点画面继续走动，按住左 Alt 呼出光标';
  panel.append(title, tabs);
  // 每页的内容由各模块自己填；这里只管切换
  const pages = ([['lights', '光强', lights], ['tuning', '第一关参数', tuning], ['gm', '第二关 GM', gm], ['balance', '第三关参数', balance], ['volumes', '音效音量', volumes], ['sounds', '音效预览', sounds]] as const).map(([id, text, page]) => {
    const tab = document.createElement('button');
    tab.type = 'button'; tab.textContent = text; tab.dataset.page = id;
    tab.onclick = () => { current = page; sync(); };
    page.id = id; page.className = 'page';
    tabs.append(tab); panel.append(page);
    return { page, tab };
  });
  let open = false, current: HTMLElement = lights, tunable = false;
  /** 没选中的页也标成 hidden：各页靠它判断要不要刷新自己的内容 */
  function sync() {
    if ((current === tuning || current === balance) && !tunable) current = lights;
    panel.hidden = !open;
    for (const { page, tab } of pages) {
      page.hidden = !open || page !== current;
      tab.ariaPressed = String(page === current);
      if (page === tuning || page === balance) tab.hidden = !tunable;
    }
  }
  sync();
  debug.hidden = true;
  bots.type = 'button'; bots.textContent = '放入模拟玩家';
  document.body.append(panel);
  $('hud').append(debug);
  $('leave').before(bots);
  const table = document.querySelector<HTMLTableElement>('#pause table')!;
  for (const texts of [['放入 / 移走模拟玩家', 'B', ''], ['飞行 / 落地', 'F', ''], ['大地图', 'F4', ''], ['呼出光标', '按住左 Alt', '']]) { const row = table.insertRow(); for (const text of texts) row.insertCell().textContent = text; }
  return {
    tuning, gm, balance, lights, volumes, sounds, debug, bots,
    /** 开或关调参面板，返回是否开着。canTune：服务器允许调关卡参数，否则不显示那一页 */
    toggle(canTune: boolean) { tunable = canTune; open = !open; sync(); return open; },
    close() { open = false; sync(); },
  };
}

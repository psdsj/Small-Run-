// 测试功能的界面：调参面板、光强面板、音效预览面板、网络信息、模拟玩家按钮。只在 DEV_TOOLS 为 true 时创建，所以不写在 index.html 里。
const $ = (id: string) => document.getElementById(id)!;

export function createDevTools() {
  const tuning = document.createElement('div'), lights = document.createElement('div'), sounds = document.createElement('div'), debug = document.createElement('pre'), bots = document.createElement('button');
  tuning.id = 'tuning'; lights.id = 'lights'; sounds.id = 'sounds'; tuning.className = lights.className = sounds.className = 'tuning'; debug.id = 'debug'; bots.id = 'bots';
  tuning.hidden = lights.hidden = sounds.hidden = debug.hidden = true;
  bots.type = 'button'; bots.textContent = '放入模拟玩家';
  document.body.append(tuning, lights, sounds);
  $('hud').append(debug);
  $('leave').before(bots);
  const row = document.querySelector<HTMLTableElement>('#pause table')!.insertRow();
  for (const text of ['放入 / 移走模拟玩家', 'B', '']) row.insertCell().textContent = text;
  return { tuning, lights, sounds, debug, bots };
}

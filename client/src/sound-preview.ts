// 音效预览面板（F9，仅 DEV_TOOLS）：一个人开发时，要两个人配合才出得来的声音也能点一下就听到。只在自己这里播放，不经过服务器。
export type SoundList = Record<string, () => Float32Array<ArrayBuffer>>;

/** groups：分组标题 → 这一组的音效。play：按假想的距离（米）播放 */
export function createSoundPanel(root: HTMLElement, groups: Record<string, SoundList>, play: (samples: Float32Array<ArrayBuffer>, distance: number) => void) {
  const title = document.createElement('b'), row = document.createElement('label'), line = document.createElement('div'), range = document.createElement('input'), shown = document.createElement('span');
  title.textContent = '音效预览 · F9 关闭 · 点画面继续走动';
  Object.assign(range, { type: 'range', min: '0', max: '30', step: '1', value: '1', ariaLabel: '距离' });
  // 游戏里的音量随距离衰减，拖远一点听听远处还剩多少
  const label = () => { shown.textContent = `${range.value} 米`; };
  range.oninput = label; label();
  range.addEventListener('keydown', (e) => { if (!/^F[249]$/.test(e.code)) e.stopPropagation(); });
  line.append(range, shown); row.append('距离', line);
  root.append(title, row);
  for (const [name, list] of Object.entries(groups)) {
    const heading = document.createElement('span'), buttons = document.createElement('div');
    heading.textContent = name;
    for (const [text, make] of Object.entries(list)) {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = text;
      b.onclick = () => play(make(), Number(range.value));
      buttons.append(b);
    }
    root.append(heading, buttons);
  }
}

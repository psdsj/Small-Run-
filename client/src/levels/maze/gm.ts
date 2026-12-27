// 第二关 GM（调参面板 F2 里的一页，仅 DEV_TOOLS）：给一个人体验用的辅助功能。
// 小地图只影响自己的画面；开局、升降门和传送由服务器执行，前两样对整个房间生效。
import type { MazeClientMsg, MazeServerMsg } from '../../../../shared/levels/maze/messages.ts';
import { HATCH_STATIONS, STATIONS } from '../../../../shared/levels/maze/layout.ts';
import type { View } from '../../net/session.ts';
import { MazeMap } from './art.ts';

const EVERY = 0.1; // 小地图多久重画一次（秒）
type Status = Extract<MazeServerMsg, { t: 'maze' }>;

export class MazeGm {
  private map = new MazeMap();
  private canvas = this.map.map.image as HTMLCanvasElement;
  private age = 0;
  private status: Status | null = null;
  private root: HTMLElement;
  private labels: (() => void)[] = [];

  constructor(root: HTMLElement, send: (msg: MazeClientMsg) => void) {
    this.root = root;
    this.canvas.id = 'maze-minimap'; this.canvas.hidden = true;
    document.getElementById('roster')!.after(this.canvas); // 和名单排在同一行，占住右上角，不会盖住名单
    const row = this.row(), solo = this.row(), hatches = this.row(), places = this.row(), stages = this.row();
    this.button(row, () => (this.canvas.hidden ? '呼出小地图' : '收起小地图'), () => { this.canvas.hidden = !this.canvas.hidden; this.age = EVERY; });
    this.button(solo, () => (this.status?.solo ? '换一道新题' : '直接开局'), () => send({ t: 'maze-gm', act: 'start' }));
    this.button(solo, () => '结束这一局', () => send({ t: 'maze-gm', act: 'stop' }), () => !this.status || this.status.state === 'idle');
    for (const [i, station] of HATCH_STATIONS.entries()) {
      // 第几关就是地图上那台摩斯机的点数，每局不同；没在解谜时还没有点数，门也本来就全开着，不用遥控
      const name = () => { const order = this.status?.order; return order ? `第 ${order[station] + 1} 关的门` : '关卡的门（开局后可用）'; };
      this.button(hatches, () => `${this.status?.forced.includes(i) ? '关闭' : '打开'}${name()}`, () => send({ t: 'maze-gm', act: 'hatch', i }), () => !this.status || this.status.state === 'idle');
    }
    for (const [i, name] of ['总控室', '迷宫入口'].entries()) this.button(places, () => `传送到${name}`, () => send({ t: 'maze-gm', act: 'go', i }));
    // 第几关对应哪台摩斯机每局不同，点的时候再查；前两个传送点是上面那两处
    STATIONS.forEach((_, n) => this.button(stages, () => `移动到第 ${n + 1} 关`, () => { const order = this.status?.order; if (order) send({ t: 'maze-gm', act: 'go', i: 2 + order.indexOf(n) }); }, () => !this.status?.order));
    this.refresh();
  }

  private row() { const div = document.createElement('div'); this.root.append(div); return div; }

  private button(row: HTMLElement, text: () => string, click: () => void, disabled = () => false) {
    const b = document.createElement('button');
    b.type = 'button';
    b.onclick = () => { click(); this.refresh(); };
    this.labels.push(() => { b.textContent = text(); b.disabled = disabled(); });
    row.append(b);
  }
  private refresh() { for (const label of this.labels) label(); }

  receive(status: Status) { this.status = status; this.refresh(); }

  /** 和总控室的地图画同样的内容，但不画升降门，另外标出自己；没在解谜时也标出摩斯机的位置 */
  update(dt: number, order: number[] | null, players: Iterable<View>, me: View | null) {
    this.age += dt;
    if (this.canvas.hidden || this.age < EVERY) return;
    this.age = 0;
    this.map.draw(order, null, players, { me });
  }
}

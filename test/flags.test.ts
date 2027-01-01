import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import type { WebSocket } from 'ws';
import { build } from 'vite';
import { Room } from '../server/room.ts';
import { DEV_TOOLS } from '../shared/flags.ts';
import type { ServerMsg } from '../shared/protocol.ts';

test('main 分支关闭测试功能，dev 分支打开', (t) => {
  let branch = '';
  try { branch = execFileSync('git', ['branch', '--show-current'], { encoding: 'utf8' }).trim(); } catch { /* 不在 git 仓库里 */ }
  if (branch !== 'main' && branch !== 'dev') return t.skip('不在 main 或 dev 上');
  assert.equal(DEV_TOOLS, branch === 'dev', `${branch} 分支的 shared/flags.ts 不对，见 dev 分支的 docs/architecture.md「分支」`);
});

test('打包出的网页只在开关打开时含有测试功能', async () => {
  const result = await build({ configFile: false, root: 'client', logLevel: 'silent', build: { write: false } });
  const { output } = Array.isArray(result) ? result[0] : result as Extract<typeof result, { output: unknown }>;
  const text = output.map((f) => (f.type === 'chunk' ? f.code : /\.html$/.test(f.fileName) ? String(f.source) : '')).join('\n');
  assert.ok(text.includes('复制邀请链接'), '没取到网页内容');
  for (const word of ['清空日志', '放入模拟玩家', '放入 / 移走模拟玩家', '飞行 / 落地','第一关参数', '调参 · F2', '音效预览', '音效音量', '抽题翻页', '推拉门关上', '颜料笔蘸颜料', '抓住铆钉', '截图快门', '草地脚步', '图案板入槽', '第二关迷宫', '第二关 GM', '第三关参数', '小球回到起点', '小球撞墙', '呼出小地图', '呼出光标', '直接开局', '传送到', '复制当前值', '保存当前配置', '未确认指令', '"lag"|`lag`']) {
    assert.equal(new RegExp(word).test(text), DEV_TOOLS, word);
  }
  assert.ok(!text.includes('__game'), '__game 只应在 npm run dev 时存在');
});

test('服务器只在开关打开时接受调参和模拟玩家', () => {
  const log: ServerMsg[] = [], ws = { OPEN: 1, readyState: 1, close() {}, send: (d: string) => log.push(JSON.parse(d)) } as unknown as WebSocket;
  const room = new Room('TEST'), id = room.join(ws, 'A', null)!;
  room.receive(id, ws, { t: 'bots', on: true });
  room.receive(id, ws, { t: 'tune', key: 'fogSeconds', value: 1 });
  room.receive(id, ws, { t: 'maze-gm', act: 'start' }); room.tick();
  assert.equal(log.some((m) => m.t === 'maze' && m.state === 'open'), DEV_TOOLS);
  room.receive(id, ws, { t: 'balance-tune', key: 'maxTilt', value: 1 });
  const balance = log.findLast((m) => m.t === 'balance-config')!;
  assert.equal(balance.config.maxTilt === 1, DEV_TOOLS);
  room.receive(id, ws, { t: 'save-tuning', panel: 'balance', values: { maxTilt: 1 } });
  assert.equal(log.some((m) => m.t === 'saved'), DEV_TOOLS);
  const roster = log.findLast((m) => m.t === 'roster')!, config = log.findLast((m) => m.t === 'config')!;
  assert.equal(roster.players.length > 1, DEV_TOOLS);
  assert.equal(config.config.fogSeconds === 1, DEV_TOOLS);
});

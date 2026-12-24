// 让启动器知道本机已经开着游戏页，不必再开一个。停在大厅、还没进房间时也要算，所以不能用游戏连接来判断。
// 启动器总是用 localhost 打开游戏，朋友的页面不需要这条连接。
export function announcePage() {
  if (location.hostname !== 'localhost') return;
  const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/page`);
  ws.onclose = () => setTimeout(announcePage, 2000); // 服务器重开后，旧页面仍然算开着
}

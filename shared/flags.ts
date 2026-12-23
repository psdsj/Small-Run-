// 编译开关。dev 分支为 true，main 分支为 false；两个分支只应相差这一行，合并时各自保留。
// 为 false 时，打包会把 if (DEV_TOOLS) 里的界面代码整段删掉，服务器也不再接受对应的消息。

/** 测试功能：F4 调参、F3 网络信息、模拟玩家 */
export const DEV_TOOLS: boolean = false;

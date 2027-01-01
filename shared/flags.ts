// 编译开关。dev 分支为 true，main 分支为 false，由发布脚本改写。
// 为 false 时，打包会把 if (DEV_TOOLS) 里的界面代码整段删掉，服务器也不再接受对应的消息。

/** 测试功能：F2 调参面板（光强、关卡参数、音效预览）、F3 网络信息、F4 大地图、日志面板、模拟玩家 */
export const DEV_TOOLS: boolean = true;

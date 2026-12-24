# BigWalk Online

网页版多人合作解谜游戏，参考 Big Walk。浏览器打开即玩，一个房间最多 12 人。
TypeScript + Three.js，服务器是 Node + WebSocket，没有数据库。

本文件写给改代码的人和 AI：玩法与美术的方向、不能破坏的规则、代码在哪。
怎么启动和操作见 [README.md](README.md)；开发命令、与原版的对应关系、联机原理见 [docs/development.md](docs/development.md)；怎么加关卡、物品、机制、环境见 [docs/architecture.md](docs/architecture.md)。

## 核心玩法

一群朋友在同一个世界里边走边聊，靠身体和声音合作解谜。新内容先对照这几条：

1. **必须合作**。谜题要两个人以上才能完成，靠信息或位置不对等：一人看得见，另一人够得着。
2. **沟通就是玩法**。语音随距离、朝向和遮挡变化；隔音房间、对讲机、玻璃上写字，都是在限制或改变沟通的方式。不要提供绕开它的渠道，例如全局文字聊天。
3. **身体就是工具**。抱起队友、踩头叠高、抢东西、踢和抛，都是真实的碰撞，不做成按钮触发的特殊动作。
4. **规则来自常识，可以试出来**。例如热气遇冷玻璃会起雾。**能玩、能互动的地方一律不加文字提示**，自己摸索出来才有乐趣；状态靠画面、声音和动作表现。
5. **失败是好笑的，不是惩罚**。摔了会晕，没有血量和死亡；道具丢了会回来，不能让关卡卡死。

操作和手感以原版为准，让老玩家一上手就习惯。数值取自原版的，在代码里标 **[原版]**，不要凭感觉改；自行设定的不要标。
只参考原版的数值和行为，不使用它的代码和素材。

## 美术风格

**人造的极简，自然的写实**，两者的对比就是本作的样子。

| | 做法 |
|---|---|
| 角色、道具、关卡建筑 | 代码拼出的球、胶囊、方块、圆柱；纯色 `MeshLambertMaterial`，不用贴图和描边。颜色取自 `shared/world/solid.ts` 的 `PALETTE` 和 `shared/protocol.ts` 的 `COLORS` |
| 地形、水、天空、草木、岩石 | 贴近真实：照片材质、自然光照、远景雾。都在 `client/src/env/` |
| 光照 | 16 分钟一昼夜。夜里要能玩，关卡室内自带灯光 |
| 界面 | 米色底 `#f4efe6`、深蓝灰字 `#26303a`、橙红强调 `#e4572e`，圆角；游戏内用图标、颜色和动效，不用文字 |

- 用颜色表达玩法：同一关里不同的一方用冷暖色区分，例如 A 房橙、B 房蓝。
- 能互动的东西要比环境鲜艳，远处也看得出来。
- 外部素材只用 CC0，并在 `docs/development.md` 注明来源。
- 新画面要在低、中、高三档画质下都能看。

## 不能破坏的规则

- **服务器说了算**。客户端只上传按键和朝向，位置和谜题结果由服务器判定；来自网络的内容都要校验。
- **`shared/` 在两端结果必须一致**。不要用 `Math.random()`、时钟、DOM 或 Three.js；随机分布用固定种子。
- **看到的就是碰到的**。碰撞和渲染读同一份 `Solid` 数据，不要另摆一份只有画面的墙。
- **游戏内不出现任何文字提示**，除非用户特别说明，否则会破坏探索的乐趣。场景里和界面上都一样：操作说明、状态、通知、告示牌都不行，改用图标、颜色、动作或声音。道具怎么用、机关为什么没反应也不提示，让玩家自己摸索。例外只有三类：玩家自己输入的内容（名字、聊天、玻璃上的字），房间信息和玩家名单，以及右下角的帧率、丢包率、延迟。进房前的大厅、Esc 菜单和 `DEV_TOOLS` 测试界面不算游戏内。
- **物品的顺序就是它的编号**。新物品加在末尾。
- **消息格式不兼容时**，递增 `shared/protocol.ts` 的 `PROTOCOL_VERSION`。
- **测试功能都用 `DEV_TOOLS` 包起来**（`shared/flags.ts`）。`dev` 分支为 `true`，`main` 为 `false`。客户端和服务器都要判断；界面在代码里创建，不写进 `index.html`。
- **关卡的规则放在关卡自己的目录**，不要写进 `room.ts`、`sim.ts`、`main.ts`。
- Node 直接运行 `.ts`：不能用 `enum`、构造函数参数属性等需要编译的语法，import 要带 `.ts` 后缀。
- 注释和界面文字用中文。注释写原因和限制，不复述代码。

## 代码在哪

| 目录 | 内容 |
|---|---|
| `shared/player/` | 角色控制器 `sim.ts`；抓取、搬运、投掷 `interact.ts` |
| `shared/world/` | 地形、小岛设施、树石分布、物品种类；`map.ts` 汇总成整个世界并提供碰撞查询 |
| `shared/levels/` | 各关的场地、规则、参数、消息，每关一个目录 |
| `shared/protocol.ts` | 两端之间的消息 |
| `server/` | 房间与联机 `room.ts`、物品物理 `props.ts`、模拟玩家 `bots.ts`；`levels/` 是各关的服务器规则 |
| `client/src/` | 主循环与界面 `main.ts`，设置面板 `settings.ts`；`net/` 联机与语音，`player/` 人物与输入，`world/` 建筑、物品、光照，`env/` 自然景物，`levels/` 各关的画面 |
| `scripts/` | Windows 启动器；`release.mjs` 把 `dev` 发布到 `main` |
| `test/` | `*.test.ts` 不需要浏览器；`browser*.ts` 用真实 Chrome 联机并截图 |

已有的关卡：[起雾的玻璃](docs/levels/fog-glass.md)。

## 改完之后

**只测本次改动涉及的部分，不跑全部测试**；提交推送前也一样。先用 `git diff --stat` 看改了哪些文件，再按下表选，跨几行就合起来：

| 改了什么 | 跑什么 |
|---|---|
| 任何代码 | `npx tsc`（几秒） |
| 只有文档、注释 | 不用跑 |
| `client/src/env/`、`client/src/world/world.ts`、`client/assets/` | `node test/browser-scenery.ts`，只影响一个环境时加上它的名字 |
| `client/src/world/props.ts` | `browser-carry.ts`；手电、对讲机用 `browser-voice.ts` |
| `client/src/player/` 人物外形和动作 | `poses.test.ts`、`browser-body.ts` |
| 按键、设置 | `bindings.test.ts`、`browser-settings.ts`、`browser-shortcuts.ts` |
| `shared/player/` 移动、抓取 | `sim.test.ts`、`interact.test.ts`、`browser-carry.ts` |
| `shared/world/` 地形和分布 | `environments.test.ts`、`sim.test.ts`、`browser-scenery.ts` |
| 关卡 | `glass.test.ts`、`browser-glass.ts` |
| 联机：`server/`、`client/src/net/`、`shared/protocol.ts` | `server.test.ts`、`smooth.test.ts`、`browser.ts` |
| 语音 | `browser-voice.ts` |
| 模拟玩家、测试功能 | `bots.test.ts`、`dev.test.ts`、`flags.test.ts`、`browser-bots.ts` |
| 启动器 `scripts/` | `menu.test.ts`、`browser-menu.ts` |

- 单个测试这样跑：`node --test test/sim.test.ts`、`node test/browser-carry.ts`。改了画面要看 `test/shots` 里对应的截图。
- `client/src/main.ts` 什么都经过，按改动的那一段属于哪个功能来选。
- 测过之后没再改代码，提交时不重跑；又改了，只重跑受影响的。
- 选中的测试失败，先确认是不是本次改动引起的；不是就告诉用户，不要顺带去修。
- 全部测试（`npm test` 加 `npm run test:browser`）只在用户要求时跑。发布到 `main` 时脚本会自己跑 `npm test`。
- 汇报时写明跑了哪些、没跑哪些。

其他：

- 设计和约束文档只放在 `dev` 分支。发布到 `main` 用 `node scripts/release.mjs`，不要手动合并。
- README 只写游戏简介、启动和操作，这些变了才更新，其余写进 `docs/`；关卡规则更新 `docs/levels/`；目录或接口变了更新本文件和 `docs/architecture.md`。

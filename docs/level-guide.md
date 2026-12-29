# 关卡制作指南

做新关卡、改已有关卡时**先读这一份，不要通读代码**。规则和美术方向见 [AGENTS.md](../AGENTS.md)，它优先于本文。

## 读哪些文件

| | 文件 |
|---|---|
| **必读**（共约 9 KB） | 三个接口：`shared/levels/level.ts`（场地数据）、`server/levels/level.ts`（服务器规则）、`client/src/levels/level.ts`（画面）；`shared/levels/sites.ts`（占地） |
| **改已有关卡** | 该关的 `docs/levels/*.md`，再按要改的内容打开它目录里的那一个文件 |
| **做新关卡** | 从下面“现成的能力”里挑最接近的样板，只看对应文件 |
| **按需查** | `shared/world/solid.ts`（`solid()` 的参数、`PALETTE`）、`shared/player/interact.ts`（`aimOff`、`BUTTON_SLACK`，判断准星）、`client/src/world/sounds.ts`（现成音效）、`client/src/world/prop-models.ts`（做新道具时） |
| **一般不用读** | `server/room.ts`、`client/src/main.ts`、`shared/player/sim.ts`、`client/src/env/`、`client/src/net/`、`client/src/player/`、`server/bots.ts`。它们不含关卡规则；要用的数值和接口本文都有 |

只有要新增**通用机制**（影响移动、抓取、隔音），或者现有接口不够用时，才去读最后一行，步骤见 [architecture.md](architecture.md) 的“加一种机制”。先用搜索定位到那一段，不要整份打开。

## 新关卡的步骤

假设叫 `my-level`：

1. **占地** `shared/levels/sites.ts`：在 `WIDTHS` 末尾写上宽度（含外墙和屋檐），位置自动算出。
2. **场地** `shared/levels/my-level/layout.ts`：导出一个 `LevelLayout`，没有的填空数组。不能引用 `world/map.ts` 和 `shared/player/`，会循环引用。
3. **规则** `shared/levels/my-level/puzzle.ts`：状态和判定，不含随机数，能脱离房间单独测试。准星判断函数 `aimAt` 也放这里，两端共用。
4. **消息** `shared/levels/my-level/messages.ts`：并入 `shared/protocol.ts` 的 `LevelClientMsg` / `LevelServerMsg`，`t` 不能重名，递增 `PROTOCOL_VERSION`。答案不要发给客户端。
5. **服务器** `server/levels/my-level.ts`：实现 `LevelRun`。点一下的机关写在 `use`，按住生效的写在 `step`，出题和中止写在 `doors`。随机数只在这里用。
6. **画面** `client/src/levels/my-level/view.ts`：实现 `LevelView`。`Solid` 会自动画出来，这里只画特殊的部分。`canUse` 调用同一个 `aimAt`。
7. **音效**：和画面一起做好，加进 `sounds`，见 [architecture.md](architecture.md) 的“加一种音效”。
8. **登记**：在 `shared/`、`server/`、`client/src/` 的三个 `levels/index.ts` 末尾各加一项，顺序相同。小岛的关卡大厅会自动多一个按钮，在 `client/src/world/level-hall.ts` 的 `PICTURES` 里给它画一幅画（不画会报类型错误）。
9. **测试** `test/my-level.test.ts`：规则、完整流程，以及每条路走得通、掉下去出得来。样板是 `test/maze.test.ts` 的 `setup`，它用真实的房间和物理。浏览器测试 `test/browser-my-level.ts` 加进 `package.json` 的 `test:browser`，只在用户要求时跑。
10. **文档** `docs/levels/my-level.md`，并在 `AGENTS.md` 里列出。

## 现成的能力

先看能不能用这些拼出来，不够再新增。前七项是 `LevelLayout` 的字段，关卡只写位置，碰撞、画面、准星、声音都是通用的（无光区域和升降门还要配合，见说明）。

| 能力 | 字段 | 样板 | 说明 |
|---|---|---|---|
| 解谜房 | `puzzleRooms` | 两关都用 | 关门开始、开门中止，关门后隔音，本关道具归位，没人时自动开门。`blocksRadio` 决定对讲机通不通。按钮外壳自己加进 `solids` |
| 转门 | `turnstiles` | 第二关 | 点一下到另一侧，手里的东西留下，用来挡道具 |
| 升降门 | `hatches` | 第二关 | 由规则调用 `LevelHost.setHatch` 开关；落下前自己检查门洞里有没有人和东西 |
| 铆钉 | `rivets` | 第二关 | 墙上抓住就挂着，跳跃跳开，蹲下松手；要空手 |
| 无光区域 | `dark` | 第二关 | 只剩极弱的环境光；关卡自己的灯要按 `FrameInfo.dark` 关掉 |
| 倾斜的板 | `boards` | 第三关 | 一块长方形的板，由规则调用 `LevelHost.setTilt` 改变倾斜，人站在上面跟着动；护栏等固定在板上的写进 `tilt.fixed`；不同人数用不同大小就写 `sizes`。在 `Solid` 上加 `tilt` 字段，画面由关卡自己画；底下要围起来，边缘每秒升降不要超过 1.2 米 |
| 一直隔音的房间 | `rooms` | 暂无 | 解谜房不要写在这里 |
| 对讲机频道 | 物品的 `net` | 第二关 | 一台广播器（`mic`）与多台对讲机互通，对讲机之间不通；省略 `net` 则互相都通 |
| 答案槽、提交按钮、等待和对错的表情与声音 | 无 | `fog-glass/faces.ts`、`result-sounds.ts`，用法见第二关的 `view.ts` 和 `puzzle.ts` | 表情和声音可以直接引用；槽的逻辑各关自己写 |
| 图案 | 无 | `fog-glass/symbols.ts`、`symbol-art.ts` | 9 种手绘图案 |
| 图案牌 | 物品 | `tile`（要透镜）、`plate`（直接看得见） | 透镜是 `lens` |
| 玻璃起雾、写字、擦除 | 无 | 第一关的 `pane.ts`、`view.ts` | 只支持第一关那块玻璃，再用要先抽成通用的 |
| 由字符图生成的迷宫和地图 | 无 | 第二关的 `layout.ts` 的 `ART`、`art.ts` 的 `MazeMap` | 改字符图，墙和地图一起变 |
| 按人数定规格 | `LevelHost.party` | 第三关 | 开服时选的 2、3 或 4（4 人及以上），关卡建立时读一次，之后不变。客户端不知道人数，要由关卡的消息告诉它用哪种规格 |
| GM 面板、参数页 | `LevelContext.gm`、`tuning`、`balance` | 第二关的 `gm.ts`，第三关的 `config.ts`、`tuning.ts` | 仅 `DEV_TOOLS`；每一页归一关，新关卡要用就在 `dev-tools.ts` 加一页。参数页必须能保存当前配置，见 [architecture.md](architecture.md) 的“调参” |

现有道具：`ball` 球、`torch` 手电、`radio` 对讲机、`mic` 广播器、`kettle` 热水壶、`ice` 冰块、`cloth` 布、`tile` / `plate` 图案牌、`lens` 透镜、`brush` 颜料笔。

## 设计用的数值

**人**

| | |
|---|---|
| 身体 | 半径 0.25 米；高：站 1.5、蹲 1.15、坐 1.05 米；眼高：站 1.35、蹲 0.92、坐 0.84 米 |
| 速度 | 走 2、跑 3.5、蹲走 1、蹲跑 2.5 米/秒 |
| 跳高 | 约 1.03 米；0.3 米以内直接迈上去 |
| 坡道 | 高/长超过 1.2 就走不上去 |
| 摔落 | 超过 4 米会晕 2.75 秒 |
| 站立 | 脚可以踩出边缘约 0.22 米 |
| 够得着 | 抓东西 1.5 米（越往上越近，正上方 1 米），按钮和槽 1.6 米，铆钉 1.6 米，都从眼睛算起 |

**能跳多远**（断口两边的净距离，全速助跑，按公式算的极限，已含脚踩出边缘）

| 落点比起点高 | 0 | 0.3 米 | 0.6 米 | 0.9 米 |
|---|---|---|---|---|
| 最远 | 3.6 米 | 3.4 米 | 3.1 米 | 2.6 米 |

设计时要留余量。第二关实际用的、测试验证过单人能过的：高 0.6 米时 2.8 米；连续三级各高 0.9 米；桥面宽 0.14 米的独木桥。

**空间**

| | |
|---|---|
| 只容一人的路 | 净宽 0.9 米；两人并排至少要 1 米 |
| 门洞 | 宽约 1.9 米，高 2.4–2.5 米；举着队友或最大的球过不去 |
| 举着队友能站直 | 室内高 3.3 米以上 |
| 单人上不去、要踩着同伴 | 高于约 1.1 米，低于约 2.5 米 |
| 放道具的台子 | 高 0.85–0.9 米；墙上的按钮高约 1.5 米 |
| 地面 | 室外 `GROUND` = 1；室内地板 `GROUND + 0.1` |

## 常见的坑

- **坐标都从 `levelSite('my-level')` 算起**：原点是正门那面墙的中点，关卡向 +Z（南）伸展，+X 是东。不要写死世界坐标，也不要用 `x > 0` 分左右。以后把某一关搬进自然环境，只改原点。
- **薄片会穿人**：撞进薄墙的人可能从背面被挤出去。贴在墙上的外壳、屏幕要一直嵌到墙的中线。
- **墙和门**：`walls` 里的墙不能旋转。推拉门滑进去的那一侧，墙要比门宽、比门板厚；默认沿 X 滑，装在与 Z 平行的墙上写 `along: 'z'` 并对调 `hx`、`hz`。门按钮只能贴在与 X 平行的墙上。
- **转门**只能沿 Z 通过，前后各留 1.5 米空地。
- **正门前要空着**：从关卡大厅来的人落在正门外 6 米处，围成一圈。
- **灯会透墙**：点光源没有阴影。射程要短，或者按人在哪里开关。
- **铆钉优先于别的操作**：不要钉在按钮、转门旁边。
- **不能卡死**：掉进任何坑都要能走回来；道具带不走、丢了会回来；关着门的房间里没人时要能从外面打开。
- **不写死物品编号**：小岛加一件物品，关卡的编号就顺延。用 `kind`、`symbol`、`net` 查找。
- **测试里等落地再查高度**：先多跑 0.4–0.5 秒。
- **带不进来的东西**：前往关卡是传送，手里的东西会留在原处，所以关卡要用的道具都得自己摆。

## 维护这份文档

加了通用机制、道具，或者改了上面的数值和接口，在同一次改动里更新这里。只写做关卡用得到的，实现细节放 `architecture.md`。

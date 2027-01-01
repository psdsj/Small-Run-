# 维护说明

方向和规则见 [AGENTS.md](../AGENTS.md)。这里讲各部分怎么配合，以及加新内容的步骤。

## 一帧里发生了什么

1. 客户端以 60Hz 采集按键，立即用 `shared/player/sim.ts` 预测自己的移动，同时把按键发给服务器。
2. 服务器的 `Room.tick` 以 60Hz 依次执行：
   玩家的指令（抓取、点转门和门按钮 → 移动 → 各关的 `step`）→ 被抱着的人和物 → 物品物理 → 各关的 `tick` → 每 2 个 tick 发一次快照。
3. 客户端收到快照，从权威状态重放尚未确认的按键；其他玩家延迟 100ms 插值显示。

关卡的状态不在快照里，由各关自己的消息同步。

## 依赖方向

```
shared/world/terrain, solid, props
        ↓
shared/levels/*/layout  →  shared/world/map  →  shared/player  →  shared/levels/*/规则
                                                                        ↓
                                                             server/、client/src/
```

`layout.ts` 不能引用 `map.ts` 或 `shared/player/`，否则会循环引用。

## 加一个关卡

步骤、现成的能力、设计数值和常见的坑都在 [关卡制作指南](level-guide.md)，做关卡只需要读那一份。下面两节讲通用机制的实现，要改它们时再看。

关卡都放在专门的环境「关卡」里：一块平地，没有树石草和起伏，从西往东排成一排，正门朝北对齐，位置由 `shared/levels/sites.ts` 算出，`test/environments.test.ts` 检查有没有超出占地。先专注做关卡，以后再考虑融入自然环境。

玩家从小岛广场南边的**关卡大厅**过去：后墙上每一关一个按钮，点一下传送到正门前。位置在 `shared/world/level-hall.ts`，判断准星的是 `interact.ts` 的 `pickLevel`，画面和声音在 `client/src/world/level-hall.ts`。按钮数和房间宽度随 `sites.ts` 里的关卡数自动变。

## 解谜房

关门开始、开门中止的一组房间，是通用逻辑，关卡只提供位置并响应开关门。字段见 `shared/levels/level.ts` 的 `PuzzleRoom`，第一关的 `puzzleRoom` 是样板。

| 通用部分负责 | 关卡负责 |
|---|---|
| 门的开关、碰撞、滑动动画，门按钮和它的准星 | 在 `layout.ts` 的 `puzzleRooms` 写明房间范围、门、按钮；按钮的外壳自己加进 `solids` |
| 关门后隔音，开门后恢复 | 不要再写进 `rooms`，那是一直隔音的房间 |
| 关门时，不在原来那一间里的本关道具回到原位 | 在 `LevelRun.doors(room, true)` 里出题、重置机关 |
| 能按到门按钮的那几间里没人了自动开门；门滑动的 0.6 秒内按不动 | 在 `LevelRun.doors(room, false)` 里中止解谜、禁用机关 |

- `blocksRadio` 决定关门后对讲机通不通：第一关屏蔽，第二关放行。只隔绝直接说话的，查 `roomAt`；对讲机信号查 `radioRoomAt`。
- 门默认沿 X 滑进墙里；装在与 Z 平行的墙上时写 `along: 'z'`，`hx`、`hz` 对调，样板是第二关总控室的门。滑进去的那一侧的墙要比门宽、比门板厚；按钮贴在与 X 平行的墙上，每间至少一个。
- 门的开关状态在 `map.ts` 的 `DoorState`，每个游戏房间一份。在 `Room` 里新增会用到碰撞、抓取或隔音的公开方法时，开头要调用 `useDoors(this.doors)`，否则会用到别的游戏房间的门。

转门（`turnstiles`）也是通用组件：点一下到另一侧，手里的东西留下。第二关的迷宫用它挡住手电。

## 其他通用机制

都是 `LevelLayout` 里的可选字段，关卡只写位置。前四项第二关在用，倾斜的板第三关在用。

- **升降门** `hatches`：由关卡规则开关，服务器调用 `LevelHost.setHatch`，开关状态和解谜房的门一起存在 `DoorState` 里。画面和声音在 `client/src/world/hatch.ts`。落下前由关卡自己检查门洞里有没有人。
- **铆钉** `rivets`：影响移动，写在 `sim.ts`，对准的判断在 `shared/player/rivet.ts`，画面和声音在 `client/src/world/rivets.ts`。挂着时 `PlayerState.hang` 不为 0，不能用别的东西。不要钉在按钮、转门旁边，抓铆钉优先。
- **无光区域** `dark`：镜头在里面时关掉日月和天光。点光源没有阴影，会透过墙，所以关卡的灯要按 `FrameInfo.dark` 开关。
- **对讲机频道**：物品数据的 `net`。有 `net` 的频道里只有一台广播器（`mic`），它与各对讲机互通，对讲机之间不通；省略则是普通对讲机。规则在 `shared/world/props.ts` 的 `hears`，每个频道各自一次一人发话。

- **倾斜的板** `boards`：`Solid` 的 `tilt` 字段记着顶面每米升高多少，`probe` 据此算顶面高度，所以走路、跳跃、天花板都不用另写。侧面保持竖直，画的时候要用错切而不是旋转，才与碰撞一致。
  - 固定在板上的东西（第三关的护栏）写进板的 `tilt.fixed`，各自也是带 `tilt` 的 `Solid`，支点与板相同，同样要加进关卡的 `solids`。
  - 板可以有几种规格：各规格的位置和大小写在 `Solid.sizes`，正用着第几种随倾斜一起放在快照里。护栏同理；不倾斜但跟着换的（围栏）写进 `tilt.around`。换规格按开服时选的人数定，玩到一半不要换，否则板上和周围的人会被关进板里。
  - 碰撞网格里每块板只有一份，各游戏房间的倾斜和规格存在 `DoorState.tilts`，`useDoors` 切换房间时写进去。
  - 倾斜放在快照的 `tilt` 里，与自己的权威位置是同一时刻，客户端重放按键才不会被拉扯。30Hz 更新，画面用与 `session.ts` 的 `Smoother` 相同的速度（每秒 14）追上去，脚才贴着板。
  - 整块板占据从最低处到最高处的空间，人不能待在底下。物品放在上面不会往低处滚。

## 加一种物品

1. `shared/world/props.ts`：`PropKind` 加一项。
2. 摆放：属于关卡的写进它的 `layout.ts`，其余写进 `shared/world/island.ts` 的 `islandProps`。物品按数组顺序编号，小岛在前、关卡在后，所以往小岛加物品会让关卡物品的编号顺延；两端一起更新就没有影响，但不要在别处写死编号。
3. `client/src/world/prop-models.ts`：外观，用里面的 `Kit` 拼零件，同材质的会自动合并；灯光、热气等动态效果写在 `props.ts`。**没有写外观的种类会被画成对讲机。**
4. 左键有用途时：写在 `server/room.ts` 的 `useTool`；只在某一关有用的，写在该关的 `use` 或 `step`，并在 `canUse` 里点亮准星。只影响自己画面的（如直筒透镜）写在 `client/src/world/`。用法不给提示，效果要能从画面或声音看出来。
5. 音效：抓起的声音所有物品共用，不用另做；左键有用途的，把使用时的声音一起做好，见[加一种音效](#加一种音效)。

所有物品都用双手拿、双手举过头顶。球以外的捧得高一些，两手的间距写在 `client/src/world/prop-models.ts` 的 `GRIP`；落地后很快停下。

物品的碰撞一律按半径为 `r` 的球算，外观要与它大小相近：

- 与墙、地形、其他物品，以及被人踢开：`server/props.ts`，只在服务器上算。拿在手里的会撞开别的物品，自己不受影响。
- 挡人：`shared/player/sim.ts`，两端都算。推得动的不挡人；后面顶着墙、人或别的物品，推不动了才挡。从上面落下来可以站住。
- 别人手里的物品会慢慢把人挤开。
- 自己手里的物品、头顶的队友顶到墙、关着的门或门楣时，人也走不过去：`sim.ts` 的 `loadHit`。最大的球举过头顶进不了 2.4 米高的门，要放低抱在身前；举着队友也进不去，要放下来。
- 手里的物品实际伸到哪里由 `shared/world/ball.ts` 的 `reachOut` 决定，服务器和画面用同一个结果。

## 染色棚

玩家的颜色不在大厅里选，进房后在广场西南的染色棚里互相涂。每人的头、胸、臀三个球各有一种颜料（`Look`），四肢跟着相连的球取主色：胳膊和手跟胸，腿和脚跟臀；印花取底色，不带花纹；名单上的圆点和举手图标跟头。

| 文件 | 内容 |
|---|---|
| `shared/world/dyes.ts` | 30 种颜料：10 种纯色、10 种渐变、10 种印花。线上用编号（从 1 开始）指代，所以新颜料加在末尾；`startingLook` 是刚进来时的颜色 |
| `shared/world/dye-booth.ts` | 棚子、斜面台子和 30 格颜料的位置，四支颜料笔 |
| `shared/player/paint.ts` | `useBrush`：拿着笔按左键会蘸哪一格、涂到谁的哪个球。服务器的 `Room.paint` 和客户端的准星都调用它 |
| `client/src/world/dye-art.ts` | 把颜料画成球面贴图，颜料盘、笔头和身上共用 |
| `client/src/world/dye-booth.ts` | 颜料盘、镜面和顶灯的画面 |

- 笔蘸着的颜料在快照里（`WireProp` 的最后一项），身上的颜色在名单消息（`roster`）里，涂一次重发一次名单。
- 只能涂别人，自己涂不了自己；断线重连后颜色还在。
- 西墙上的全身镜用来看自己被涂成了什么样，不能互动。镜框是 `Solid`，镜面是 Three.js 的 `Reflector`：整个场景再画一遍，所以离开 30 米就换成一块平板，影像的分辨率跟着画质走。第一人称下完整的身体平时只留影子，画镜中影像时由 `Avatar.reflect` 临时显示出来。
- 再加镜面时，照镜子和水面的做法在 `onBeforeRender` 里检查并设置 `env/shared.ts` 的 `reflection.active`，否则镜面之间会一层套一层地画。
- 球的位置按身高在站、蹲、坐三个姿势之间插值（`paint.ts` 的 `STANCES`），忽略走动时的起伏。改了 `poses.ts` 里这三个姿势的躯干位置，要同步改它。
- 加一种印花：`dyes.ts` 的 `Print` 加一项，在 `dye-art.ts` 的 `PRINTS` 里写怎么画。按球面上的方向算颜色，不要按贴图坐标算，否则两极会挤在一起、背面有接缝。

## 加一种机制

- **只有一关用**：放在该关的目录里。
- **多关通用**（像转门、解谜房那样）：在 `LevelLayout` 加一个字段描述位置，由 `map.ts` 汇总；影响移动的写进 `sim.ts`，影响物品和队友的写进 `room.ts`，画面放在 `client/src/world/`。音效和画面一起做，见[加一种音效](#加一种音效)。
- 影响移动的机制必须写在 `sim.ts`，两端才会得到同样的结果。只写在服务器上，玩家会感到被拉回。

## 加一种音效

新增能互动的实体时，音效和它在同一次改动里做好（见 AGENTS.md 的“能互动的都要有声音”）。

音效都由代码合成，不用外部素材，用 `Voice.playAt` 在某个位置播放：随距离衰减、分左右，隔音房间之间听不到。

- 通用的（抓起道具、推拉门开关、放下木头、颜料笔蘸色和上色）：波形在 `client/src/world/sounds.ts`，用里面的 `knock` 拼出敲击声。抓起的声音由 `props.ts` 在物品换到别人手里时播放，门的声音由 `puzzle-room.ts` 播放；门在墙上，门里门外都听得到。
- 只有一关用的：写在该关的画面里，通过 `LevelContext.sound` 播放。
- 新音效要加进调参面板（F2）的音效预览一页（`client/src/sound-preview.ts`）：通用的加进 `sounds.ts` 的 `previews`（脚步在 `steps.ts` 的 `stepPreviews`），关卡的加进该关 `LevelView` 的 `sounds`。名字用 `DEV_TOOLS` 包起来，并挑一个加进 `test/flags.test.ts` 的清单。
- 脚步声在 `client/src/world/steps.ts`，每种地面一种波形，各备几份轮换。什么时候落脚由 `Avatar` 从走路动作的相位得出（`stepped`、`landed`；游泳划水是 `stroked`），所以声音和脚对得上，也不用联网同步；起跳和停步也各算一步。踩的是什么由 `client/src/env/surface.ts` 的 `surfaceAt` 判断：人造的 `Solid` 和关卡场地一律是沉闷的石板声，自然地面按 `ground.ts` 画地表的同一套条件分成草地、林间、碎石、沙滩、岩石和蹚水。改了 `ground.ts` 里小路、水边、坡度的分界，要同步改 `surface.ts`；要让某个 `Solid` 踩上去不是石板声，给它写上 `ground`。加一种地面，在 `solid.ts` 的 `Ground`、`steps.ts` 的 `STEPS` 和 `LOUD`、`sound-params.ts`、试听路面 `test-paths.ts`（`shared/` 和 `client/` 各一个）各加一项。
- 脚步的音色是照原版量出来的：把原版对应的声音按三分之一倍频程的频谱、低频和高频各自的起落快慢量一遍，再调合成的参数去贴近（各种地面对应原版的哪一种，写在 `steps.ts` 的注释里）。只参考这些特征，不使用它的录音。噪声做的那一层质感比原版压得低，不然听起来像杂音。水声是例外，照一段蹚水录音的特征做：又短又脆的一声“啪”（`slap`）加一颗颗散开的水花（`spray`）；不要用音高会滑动的声音，一加就像冒泡，也不要用连成一片的噪声。
- 拍照的快门声（`sounds.ts` 的 `shutterSound`）也是照一段录音量出来的：每一下的时刻和响度、最响的频段、中间马达声的音高。机械的“咔”要用很快衰减的宽带噪声过带通来做，只用几个正弦共振会像“叮”的一声。它只有拍照的人自己听得到，用 `Voice.playHere` 播放。
- 没有持续的环境声。风声、树叶和草的沙沙声做过一版，都是循环的噪声，听起来是一片杂音，已经去掉；要再做，不能只靠滤过的噪声。
- 音效都有一个可调的音量（第三关的小球滚动和撞墙例外，`once(null, …)`，只受“全部音效”影响）：在 `shared/world/sound-params.ts` 加一项，生成波形时用 `once('名字', …)` 标上（不经过 `once` 的用 `volumes.ts` 的 `tag`），播放时自动乘上。面板里拖完会自动试听，靠的是音效预览的清单，所以两边都要加。
- 能从已有状态的变化听出来的，直接在客户端判断；听不出来的（例如换牌时槽一直是满的），由服务器发一条只用来播放声音的消息。

## 写日志

客户端用 `client/src/log.ts` 的 `log`、`logWarning`、`logError`，不要直接写 `console`：三个都会输出到浏览器控制台，`DEV_TOOLS` 打开时还会出现在日志面板（`client/src/log-panel.ts`）里。

- `log` 记正常的事件，`logWarning` 记能自己恢复或绕过的问题，`logError` 记功能坏了的情况。
- 只在事件发生时记，不要每帧记；不要记玩家聊天的内容。

## 加一个环境

1. `shared/world/terrain.ts`：写高度函数，在 `environments` 末尾加一项，`WildId` 加上新名字。各环境的 `x` 之间至少相隔 `SPACING`，某处属于离它最近的那个环境。菜单按钮会自动出现。高度函数复杂的单独放一个文件，例如海岸的 `coast.ts`。
2. `shared/world/nature.ts`：树石分布。小岛和海岸各有一段，海岸只撒礁石、不长树；新环境在这里加自己的一段，用自己的随机种子，免得已有的树石换位置。
3. `client/src/env/`：`FOG` 加上雾的浓度；地面材质在 `ground.ts`，哪里算沙、岩石、草在 `surface.ts`，水的颜色和浪在 `water.ts`，树、草、岩石在 `trees.ts`、`grass.ts`、`rocks.ts`。新的自然材质用 `shared.ts` 的 `natural()` 创建，才会有远处的山影、云影和空气感。
4. 环境里的人造物（码头的小屋、吊桥）另放一个文件，例如 `coast-site.ts`，在 `map.ts` 里并进 `solids`；桥面、地板要标 `ground = 'floor'`。要画成自然风格、不走纯色方块的东西，在 `Solid` 上标 `pass: true`，`world.ts` 就不画它，改由 `env/` 里自己的模块画（例如吊桥在 `client/src/env/bridge.ts`，在 `env/index.ts` 的 `Scenery` 里按环境挂上）；画出来的顶面要和 `Solid` 对齐。
5. 网格的格子大小决定地形的精度：有窄水道、石梯这类一两米宽的地貌时用 1 米的格子，否则用 2 米。
6. 写一份 `test/coast.test.ts` 那样的测试，让模拟的玩家把该走通的路走一遍、把不该过去的地方试一遍。

现在有三个环境：小岛、关卡、海岸。原来还有山川（雪山、湖、云杉林）和河谷（河、层状崖壁）两个只用来预览美术的场景，已经删掉，最后一个带着它们的提交是 `724aca0`。它们用过的东西都留着，新场景可以直接用：

| 留下的 | 在哪 | 原来的用法 |
|---|---|---|
| 山体、丘陵、山路 | `terrain.ts` 的 `eroded`、`rolling`、`curve`、`carve`，`Environment.path` | 山川的群山、河谷的崖壁；沿 `path` 削出能走的小路，地面画成碎石路，踩上去是 `gravel` |
| 雪 | `ground.ts` 的 `snowLine`（现在是 1000，等于没有）和 `snow` 贴图 | 山川设为 96：这个高度以上的缓坡积雪 |
| 流动的水 | `water.ts` 的 `stream`（现在是 0） | 河谷设为 -0.9；水色山川是深 `#123f45`、浅 `#456f6a`，河谷是深 `#1b3a33`、浅 `#5f7358`，浪高 0.09 和 0.2 |
| 卵石滩 | `ground.ts` 的 `shoreLayer`、`shoreTop` 和 `pebbles` 贴图 | 不是小岛、海岸的环境默认就是它 |
| 云杉、阔叶树和远处的树林 | `trees.ts`，`fir_a` `fir_b` `broad` | 小岛还在用；远处的替身树林在有远景的环境里自动出现 |
| 雾 | `env/index.ts` 的 `FOG` | 山川 0.00075，河谷 0.0011，比小岛看得远 |

以后各个环境要拼成一整片大世界：新地貌的高度函数和设施都以自己的中心为原点来写，位置只由 `environments` 里的 `x` 决定，不要在别处写死世界坐标。

## 分支

| 分支 | `DEV_TOOLS` | 用途 |
|---|---|---|
| `dev` | `true` | 开发，带调参、网络信息、日志面板和模拟玩家 |
| `main` | `false` | 给玩家的版本。这些功能不会打包进网页，服务器也不接受对应的消息 |

发布时在 `dev` 上提交好改动，然后运行：

```
node scripts/release.mjs
git push origin main
```

脚本在单独的目录里合并 `dev`，去掉只属于 `dev` 的内容，关闭 `DEV_TOOLS`，检查类型和测试，全部通过才在 `main` 上提交。

- `main` 只有游戏本身、启动器、测试和玩家看的 README。设计与约束文档（`AGENTS.md`、`CLAUDE.md`、`docs/`、`design-draft/`）只在 `dev`，清单在脚本开头的 `DEV_ONLY`。
- README 只写游戏简介、启动和操作，两个分支相同，只在 `dev` 上改。不要在里面提到只属于 `dev` 的文件，否则发布会报错。
- 不要手动把 `dev` 合并进 `main`：文档会跟着进去，或者产生冲突。
- **不要把 `main` 合并进 `dev`**，否则 `dev` 的文档会被删掉、开关会被关掉。在 `main` 上做的紧急修复，用 `git cherry-pick` 带回 `dev`。
- 开关与分支不符时，`test/flags.test.ts` 会失败。它还检查打包出的网页和服务器：新增测试功能时，把一段它独有的界面文字加进那份清单。
- `main` 的源码里仍有 `server/bots.ts` 等文件，只是不会启用。删掉它们会让每次合并都产生冲突。

## 调参

在 `dev` 分支的游戏里按 F2 打开调参面板，实时调整，满意后点“保存当前配置”。

| 面板 | 代码里的默认值和范围 |
|---|---|
| 第一关参数 | `shared/levels/fog-glass/config.ts` |
| 第三关参数 | `shared/levels/balance/config.ts` |
| 光强 | `shared/world/light-params.ts` |
| 音效音量 | `shared/world/sound-params.ts`，都是倍数，1 为代码里写的响度 |

- 保存的值写进 `server/tuning.json`，只记与代码默认值不同的，盖过代码里的。**改代码里的默认值却不起作用时，先看这个文件里是不是也有这一项**；想回到代码里的值，删掉那一项。
- 这个文件要提交，会随发布进入 `main`：`main` 不能保存，但照样使用里面的值。
- 不直接改写 `config.ts`，因为 `npm run dev` 会随之重启，把正在玩的人都断开。
- 保存只影响之后新建的房间；已经开着的别的房间不变。光强和音效音量由服务器在进房时下发。
- 测试里的 `new Room()` 默认把参数存在内存里，不读也不写这个文件。

**加一个参数面板**：参数表用 `shared/tuning.ts` 的 `param` 写，在 `shared/panels.ts` 的 `PANELS` 登记；界面用 `client/src/tuning-panel.ts` 的 `Panel`，自带恢复默认、保存当前配置、复制当前值；关卡在服务器用 `LevelHost.tuned('面板名')` 取初始值。

## 参与人数

启动器里选的人数（2、3、4 人及以上）经环境变量 `PARTY` 传给游戏服务器，再到每个房间、每一关的 `LevelHost.party`。每关建立时据此选规格，之后不变，与实际来了几个人无关。目前只有第三关有三种规格，第一、二关只有一种。

## 测试

| 命令 | 用途 |
|---|---|
| `npx tsc` | 类型检查 |
| `npm test` | 模拟、规则、服务器 |
| `node test/browser-glass.ts` | 单独跑某个浏览器测试，截图在 `test/shots` |
| `npm run test:browser` | 全部浏览器测试 |

浏览器测试对时间敏感，要逐个跑。同时开几组会抢 CPU，出现与代码无关的失败。

开发模式下，浏览器控制台里的 `__game` 可以读取内部状态，例如 `__game.levels[0]` 是第一关的画面对象。
`?lag=` 和 `TIME_OF_DAY` 见 [开发与参考](development.md#测试功能)。

## 尚未拆开的地方

等第二个例子出现时再处理，现在拆只能靠猜：

- `client/src/net/session.ts` 和 `client/src/player/avatar.ts` 直接引用第一关的 `touch.ts`（手贴在玻璃上的位置）。再有关卡需要手贴某个表面时，改成关卡接口的一部分。
- 物品的种类、外观和用途分散在三处，见“加一种物品”。种类多了以后可以合并成一张表。
- 没有统一的关卡进度。第一关自己判定完成，并在两间都没人时重置，见 `shared/levels/fog-glass/puzzle.ts`。
- 图案牌的画面 `client/src/world/props.ts` 直接引用第一关的图案。

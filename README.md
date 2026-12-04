# 疯狂料理研究所

Cocos Creator 3.8.8 与 TypeScript 工程。将项目根目录导入 Creator，打开 `assets/scenes/Main.scene`，点击编辑器的预览按钮即可从启动页开始游玩。设计分辨率为 750 × 1624，预览可用竖屏设备尺寸检查顶部安全区、棋盘和底部收集槽。

## 工程入口

| 路径 | 用途 |
| --- | --- |
| `assets/scenes/Main.scene` | 挂载 `LabApp` 与 Canvas 的主场景 |
| `assets/resources/prefabs` | screens 目录存放 30 个界面、弹层与状态预制体，items 目录存放列表与槽位预制体 |
| `assets/scripts/ui` | 界面路由、滚动列表、弹层、棋盘表现及平台适配 |
| `assets/scripts/domain` | 配方实例分配、会话、效果、机制、订单与存档 |
| `assets/resources/config` | 客户端启动读取并校验的 28 张八大菜系 V1.1 RUN 表 |
| `assets/bundles` | 食材和成品 Asset Bundle，按配置的生效资源键加载 |
| `tools` | Creator 构建入口和规则、可解性、资源及预览验收 |

主场景在启动、选关和局内路由之间保留 Canvas。界面通过 Cocos 原生组件和预制体生成，在 assets/resources/prefabs/screens 中双击对应的 UI01–UI30 资源即可编辑页面或弹层，在 items 中调整列表条目。点击、长按与相邻食材连划发送实例命令，显示状态来自已结算的领域会话。30 张设计图用于布局与样式参考，预览中的关名、进度、可用工具和候选料理随实际数据变化。

四种玩法从首次进入首页起即可选择。主线从第一张食单开始，36 关依序推进。地方委托的 16 条路线共 64 桌，任意一桌都可以作为第一局。4 张黑暗挑战也可任选，自由实验可直接取料。每张食材牌独立铺在棋盘上，牌面交错覆盖。104 关开局各有 8–14 张可选食材，最深遮挡链为 3–7 层。被压住的牌面会变暗，移开覆盖它的所有上层牌后在原位亮起。第 1 关有 32 张食材牌，开局可选 10 张，支持先三同或先做辣椒炒肉。[开局截图](output/食材叠盘_第1关开局.png)和[三同提示截图](output/食材叠盘_三同提示.png)取自 Web Mobile 手机尺寸预览。正式册按菜系收录 160 道菜，24 张寻艺手记分别记录成菜和工艺图。编辑入口为 [Luban 源表与字段索引](config/luban/README.md)。[客户端验收记录](output/疯狂料理研究所_八大菜系客户端实现验收_V1.1.md)记录构建、存档、资源和剩余人工验收。

## 本地验证

用 Creator 打开项目并完成资源导入后，从项目根目录运行以下命令。脚本默认使用本机 Creator 3.8.8 路径。安装在其他位置时传入 `-Creator`。

```powershell
pwsh -File tools/check.ps1 -FullCoverage
pwsh -File tools/build.ps1 -Platform web-mobile
```

`check.ps1` 编译 TypeScript，使用项目域逻辑重放 104 个盘面，并核对素材文件和加载路径。`-FullCoverage` 增加新版候选索引与小池穷举对照，并从隔离归档重放旧版机制、道具及组合回归。源表重导出、PDF 逐行对照与 Creator 预览探针的命令见 [V1.1 验收报告](config/luban/验收报告_V1.1.md)。Web Mobile 构建目录为 `build/web-mobile`。

`tools/verify-preview.cjs` 对 Creator 生成的 Web Mobile 包执行 Playwright 触控测试。`tools/verify-cuisine-preview.cjs <URL>` 逐一比较 28 张 JsonAsset、570 个生效资源键与 18 个兼容键。可通过 `COOKING_PLAYWRIGHT` 指定本地 Playwright 模块，通过 `COOKING_BROWSER` 指定已有浏览器。测试使用隔离的浏览器档案，截图及逐图证据输出到 `temp`。

## 素材

加载页和首页的八大菜系背景由内置图像生成工具制作。加载页 `assets/resources/art/home.jpg` 以开背大虾、锅火为前景，后方用不同器皿呈现麻婆豆腐、鲍鱼炖盅、笋烧腊肉、叉烧、狮子头、剁椒鱼和龙井虾仁。首页 `assets/resources/art/homeSignature.jpg` 保留筷子夹开东坡肉的近景，以松鼠鳜鱼、虾饺、葱烧海参、宫保鸡丁、辣椒炒肉、毛豆腐和荔枝肉围桌。首页与图鉴共用 `items/Navigation.prefab`，本地存档记录最后选中的页签。「玩法」和「设置」位于首页下方主线入口右侧。

两张宴席图采用庭院暖日光。内页以杏白织锦、梅枝和青绿山水衬托深色文字，棋盘使用浅青釉竹框托盘。菜单卡、朱砂色弹窗题签和按钮通过九宫格切片保留角花比例，运行时的选中、可用和禁用颜色在 `assets/scripts/ui/Kit.ts` 中定义。图鉴和未知配方共用盖碗图标。独立食材、料理和道具使用透明底图集。背景循环和四组交互提示音由项目开发时合成。

工程构建与包内资源检查在本地进行。交付范围为 Cocos Creator 工程与其预览。


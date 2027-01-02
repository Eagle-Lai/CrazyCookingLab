# 翻翻就开席

Cocos Creator 3.8.8 与 TypeScript 工程。将项目根目录导入 Creator，打开 `assets/scenes/Main.scene`，点击编辑器的预览按钮即可从启动页开始游玩。设计分辨率为 750 × 1624，预览可用竖屏设备尺寸检查顶部安全区、棋盘和底部收集槽。

## 工程入口

| 路径 | 用途 |
| --- | --- |
| `assets/scenes/Main.scene` | 挂载 `LabApp` 与 Canvas 的主场景 |
| `assets/resources/prefabs` | screens 目录存放 29 个界面、弹层与状态预制体，items 目录存放列表与槽位预制体 |
| `assets/scripts/ui` | 界面路由、滚动列表、弹层、棋盘表现及平台适配 |
| `assets/scripts/domain` | 配方实例分配、会话、效果、机制、订单与存档 |
| `assets/resources/config` | 客户端启动读取并校验的 30 张八大菜系 V1.1 RUN 表，含[三语文案](config/luban/README.md#维护三语文案) |
| `assets/bundles` | 食材和成品 Asset Bundle，按配置的生效资源键加载 |
| `tools` | Creator 构建入口和规则、可解性、资源及预览验收 |

主场景在启动、食单和局内路由之间保留 Canvas。界面通过 Cocos 原生组件和预制体生成，在 assets/resources/prefabs/screens 中双击对应的 UI01–UI13、UI15–UI30 资源即可编辑页面或弹层，在 items 中调整列表条目。点击、长按与相邻食材连划发送实例命令，显示状态来自已结算的领域会话。30 张历史设计图用于布局与样式参考，预览中的关名、进度、可用工具和候选料理随实际数据变化。

首页的「正篇食单」从开局开放全部 36 关，「继续正篇」指向编号最早的未完成关卡。风味寻访的 16 条路线共 64 桌，87 张黑暗挑战也可任选。图鉴的 254 个条目都可直达对应关卡，优先使用正篇，其次是风味寻访和黑暗挑战。同种玩法内选编号最早的对应食单。原食单之外的 30 个条目分布于 24 个正篇关卡。从食单或图鉴进入关卡，都会摆上标有「加做用料」的食材，完成料理后立即收录，原食单照常结算。

黑暗挑战和图鉴的「风味挑战」页签都可按南北差异、地方风味、味道反差、口感变化、香气碰撞筛选，分别有 8、15、22、21、21 道。「南北差异」把豆腐脑、粽子、元宵与汤圆、上海粢饭团的两种吃法成对陈列，图鉴详情可双向翻看。地方风味标明当地吃法及初尝体验，另外三类为厨房试作。每道菜的分类、地区或试作标记、品尝说明与配方在 [黑暗配方源表](config/luban/Datas/DarkRecipe_黑暗配方.xlsx) 中维护。

每张食材牌独立铺在棋盘上，牌面交错覆盖。187 关的基础棋盘开局各有 8–14 张可选食材，最深遮挡链为 3–7 层。被压住的牌面会变暗，移开覆盖它的所有上层牌后在原位亮起。第 1 关有 32 张食材牌，开局可选 10 张，支持先三同或先做辣椒炒肉。[开局截图](output/食材叠盘_第1关开局.png)和[三同提示截图](output/食材叠盘_三同提示.png)取自 Web Mobile 手机尺寸预览。正式册按菜系收录 160 道菜，24 张寻艺手记分别记录成菜和工艺图。编辑入口为 [Luban 源表与字段索引](config/luban/README.md)。[客户端验收记录](output/翻翻就开席_八大菜系客户端实现验收_V1.1.md)记录构建、存档、资源和剩余人工验收。

## 本地验证

预览与美术工具使用 Node.js 24。在根目录运行 `npm ci` 安装已登记版本，再运行 `npx playwright install chromium` 或设置 `COOKING_BROWSER`。

用 Creator 打开项目并完成资源导入后，从项目根目录运行以下命令。脚本默认使用本机 Creator 3.8.8 路径。安装在其他位置时传入 `-Creator`。

```powershell
python -m pip install -r config/luban/requirements.txt
pwsh -File tools/check.ps1 -FullCoverage
pwsh -File tools/build.ps1 -Platform web-mobile
```

`check.ps1` 编译 TypeScript，使用项目域逻辑重放 187 个盘面，并核对素材文件和加载路径。`-FullCoverage` 增加新版候选索引与小池穷举对照，并从隔离归档重放旧版机制、道具及组合回归。源表重导出、PDF 逐行对照与 Creator 预览探针的命令见 [V1.1 验收报告](config/luban/验收报告_V1.1.md)。Web Mobile 构建目录为 `build/web-mobile`。

`tools/verify-preview.cjs` 对 Creator 生成的 Web Mobile 包执行 Playwright 触控测试。`tools/verify-cuisine-preview.cjs <URL>` 逐一比较 30 张 JsonAsset、653 个生效资源键与 18 个兼容键。可通过 `COOKING_PLAYWRIGHT` 指定本地 Playwright 模块，通过 `COOKING_BROWSER` 指定已有浏览器。测试使用隔离的浏览器档案，截图及逐图证据输出到 `temp`。

## 素材

加载页和首页的八大菜系背景由内置图像生成工具制作。加载页 `assets/resources/art/home.jpg` 以开背大虾、锅火为前景，后方用不同器皿呈现麻婆豆腐、鲍鱼炖盅、笋烧腊肉、叉烧、狮子头、剁椒鱼和龙井虾仁。首页 `assets/resources/art/homeSignature.jpg` 保留筷子夹开东坡肉的近景，以松鼠鳜鱼、虾饺、葱烧海参、宫保鸡丁、辣椒炒肉、毛豆腐和荔枝肉围桌。首页与图鉴共用 `items/Navigation.prefab`，本地存档记录最后选中的页签。「玩法」和「设置」位于首页正篇入口右侧。

首页采用中式席单布局，朱红页眉、底栏和暖米色食单衬托宴席大图，正篇进度和图鉴进度位于入口上方。主操作和选中筛选项使用朱红，蜜金用在底部选中页签和细边。食单按菜系显示席印和代表菜，备菜棋盘使用榆木案台，菜谱与首次出菜页把成品特写置于菜名和用料前。图鉴通过文字区分「已做」和「未做」，可公开的菜图保持原色，未揭晓的料理使用盖碗图标。筛选可查看档次与寻艺条件。运行时按钮和选中色值在 `assets/scripts/ui/Kit.ts` 中定义。背景循环和四组交互提示音由项目开发时合成。

棋盘、备料详情、出菜和图鉴共用 602 张食物近景，按各自画幅居中裁切。首关的 11 种食材、5 种前置备料和 12 道成品有独立创作的特写。83 道新增风味挑战使用专属成品近景。其余图片由登记的高清透明母稿在青石或榆木台面上重新构图。编辑源图位于 [美食特写原图](output/美食特写原图)。运行 `node tools/import-food-photos.cjs`（依赖 sharp）可重建两个美术分包中的 45 张图集及其格位索引。`tools/import-cuisine-art.py` 生成配套的透明小图，供资源回退和紧凑图标使用。

微信构建使用 Pillow 将旧版兼容料理小图保存为索引 PNG，再检查主包和整包大小。工程构建与包内资源检查在本地进行。交付范围为 Cocos Creator 工程与其预览。


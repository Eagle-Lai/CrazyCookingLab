# 翻翻就开席 · 八大菜系 Luban V1.1

[验收结果与两条联查](验收报告_V1.1.md) · [待接入及审稿事项](ISSUES.md) · [可编辑 Excel](Datas/) · [Luban 定义](Defines/tables.xml)

编辑 `Datas/*.xlsx`。每个工作簿对应一张表，前三行为 `##var`、`##type`、`##comment`，从第 4 行起填写记录。稳定 ID 不随改名、换图、调序而变。修改字段时同步更新 XML、数据字典和涉及的接口。数组列以 `#format=json` 输入，空数组填 `[]`，可空标量留空。道具库存的 Excel 单元格形如 `[["TOOL_UNDO",0]]`，导出为对象。布尔、数字和 null 均保留原类型。

## 维护三语文案

在 [Localization_多语言.xlsx](Datas/Localization_多语言.xlsx) 修改 `zhHans`、`zhHant` 和 `en`，然后执行下方导出和校验。新词条使用唯一的 `id`，`source` 填预制体、代码或业务表使用的匹配原文。调整译文时保持这两列不变。相同原文如果需要不同译法，调用处和表中应使用不同的匹配键。

- 参数使用 `{0}`、`{1}` 等，允许调换顺序。导出时检查重复键、空白译文、占位符及英文中残留的汉字。
- `Boot.` 开头的条目还会生成到 `BootLanguage.ts`，供首帧及加载失败时使用。其余界面加载 `Localization.json`。不要直接编辑这两个生成文件。
- 首次启动跟随系统语言。设置页的语言选择单独保存在设备上。关卡判断、配方匹配和存档继续使用业务数据。

## 重导出与校验

从项目根目录运行。源表工具使用 Python 3.12、.NET 8 和 Luban 4.12 或 5.1。将环境变量 LUBAN_DLL 指向本机 Luban.dll。导出器按 CLI 能力选择严格校验参数。

~~~powershell
$python = (Get-Command python).Source
$dotnet = (Get-Command dotnet).Source
$luban = (Resolve-Path $env:LUBAN_DLL).Path
& $python -m pip install -r config/luban/requirements.txt
$env:PYTHONIOENCODING = 'utf-8'
& $python config/luban/export.py --dotnet $dotnet --luban-dll $luban
& $python config/luban/export.py --dotnet $dotnet --luban-dll $luban --check
& $python config/luban/audit_sources.py
pwsh -File tools/check.ps1 -FullCoverage -Python $python
~~~

`export.py` 先在临时目录调用 Luban，再核对结构、主外键和 V1.1 内容条件后发布。QA 路径按回放时每步实际事件和槽数保存，改盘面、配方或限制后需要同步核对这两张快照。完整检查编译当前域逻辑，重放新版路径，并在临时隔离目录对 V1.0 固定案例做回归。原 34 张表及旧脚本已保存在 [V1.0 归档](archive/V1.0.zip)。

## 数据关系

- `Dish.recipeId` 对应三个 Recipe 表中的唯一配方。`RecipeInput(recipeId,slotIndex)` 指向同一个物品身份，每槽消耗一个不同实例。制成备料用 Dish 表示，可继续作输入。
- 正式册以 `MenuCard.dishId` 计数。菜卡的中文档次、发现方式与料理类别独立。`LevelObjective` 引用委托要做的菜。`Level.rewardJournalId` 引用领图手记，`Journal.dishId` 引用亲手发现的成品。
- `CookbookChallenge` 为 30 个额外图鉴条目登记正篇归属与加做用料。食材放在基础棋盘之外的一排，原食单的制作目标和过关条件沿用 `LevelObjective`。
- `ArtSource.sourcePath` 相对于 `output/八大菜系_明亮日光美术资源_V1.1`。运行图用 `tools/import-cuisine-art.py` 从带 SHA-256 的母稿生成。`Art.loadKey` 是包内加载地址，`liveKey` 登记通过引擎加载验证的业务键，`iconKey` 用于掉图时降级。改图后复跑 Creator 构建与逐图探针。
- 启动主动加载 30 张 RUN 表。QA/DOC 放在运行时目录之外。导出从 `CultureSource` 同步客户端白名单，仅保留 ID、题名和 URI。

## 表清单

### RUN · 客户端配置（30 张）

| 源表 | 主键 | 行 | 用途 | 导出 |
|---|---|---:|---|---|
| [GlobalSetting · 全局参数](Datas/GlobalSetting_全局参数.xlsx) | `key` | 26 | 槽数、确认、三同及连划全局规则 | [JSON](../../assets/resources/config/GlobalSetting.json) |
| [Ingredient · 食材配置](Datas/Ingredient_食材配置.xlsx) | `id` | 348 | 基础食材牌、形态、状态与长按词 | [JSON](../../assets/resources/config/Ingredient.json) |
| [Tag · 标签定义](Datas/Tag_标签定义.xlsx) | `tagId` | 38 | 分类与可选配方标签 | [JSON](../../assets/resources/config/Tag.json) |
| [IngredientTag · 食材标签](Datas/IngredientTag_食材标签.xlsx) | `ingredientId+tagId` | 348 | 基础牌与标签的关系 | [JSON](../../assets/resources/config/IngredientTag.json) |
| [State · 状态定义](Datas/State_状态定义.xlsx) | `stateId` | 7 | 可取、可入配方、参与匹配键的状态 | [JSON](../../assets/resources/config/State.json) |
| [StateTransition · 状态变化](Datas/StateTransition_状态变化.xlsx) | `transitionId` | 14 | 效果触发的状态变化 | [JSON](../../assets/resources/config/StateTransition.json) |
| [Dish · 料理成品](Datas/Dish_料理成品.xlsx) | `id` | 254 | 正式菜、备料、趣作、黑暗挑战的独立产物身份 | [JSON](../../assets/resources/config/Dish.json) |
| [NormalRecipe · 普通配方](Datas/NormalRecipe_普通配方.xlsx) | `recipeId` | 165 | 正式菜与中间备料的确定配方 | [JSON](../../assets/resources/config/NormalRecipe.json) |
| [OddRecipe · 奇葩配方](Datas/OddRecipe_奇葩配方.xlsx) | `recipeId` | 2 | 两道趣作的确定配方 | [JSON](../../assets/resources/config/OddRecipe.json) |
| [DarkRecipe · 黑暗配方](Datas/DarkRecipe_黑暗配方.xlsx) | `recipeId` | 87 | 87 道挑战的配方、分类、出处、品尝说明与对照成品 | [JSON](../../assets/resources/config/DarkRecipe.json) |
| [RecipeInput · 配方输入](Datas/RecipeInput_配方输入.xlsx) | `recipeId+slotIndex` | 772 | 按配方和槽号指定精确输入、状态、数量、替代 | [JSON](../../assets/resources/config/RecipeInput.json) |
| [ConflictRule · 兼容冲突规则](Datas/ConflictRule_兼容冲突规则.xlsx) | `ruleId` | 24 | 运行时的三同顺序及候选处理 | [JSON](../../assets/resources/config/ConflictRule.json) |
| [IngredientInteraction · 食材交互](Datas/IngredientInteraction_食材交互.xlsx) | `interactionId` | 1 | 虾仁与笋丁同槽的非消耗提示 | [JSON](../../assets/resources/config/IngredientInteraction.json) |
| [DishEffect · 料理效果](Datas/DishEffect_料理效果.xlsx) | `effectId` | 24 | 道具效果及葱香茶雪的冰封处理 | [JSON](../../assets/resources/config/DishEffect.json) |
| [Tool · 道具表](Datas/Tool_道具表.xlsx) | `toolId` | 10 | 道具库存、生效条件及真实图标 | [JSON](../../assets/resources/config/Tool.json) |
| [LevelMechanism · 关卡机制](Datas/LevelMechanism_关卡机制.xlsx) | `mechanismId` | 4 | 开放、叠层、候选与木耳预装槽 | [JSON](../../assets/resources/config/LevelMechanism.json) |
| [Level · 关卡配置](Datas/Level_关卡配置.xlsx) | `levelId` | 187 | 模式、所属路线、顺序、前置、限制、库存、食单、来源与奖励 | [JSON](../../assets/resources/config/Level.json) |
| [LevelObjective · 关卡目标](Datas/LevelObjective_关卡目标.xlsx) | `objectiveId` | 254 | 成菜、黑暗成菜与清盘的现有事件目标 | [JSON](../../assets/resources/config/LevelObjective.json) |
| [BoardInstance · 棋盘实例](Datas/BoardInstance_棋盘实例.xlsx) | `levelId+instanceId` | 6300 | 逐关实例的占位、状态、层级与遮挡 | [JSON](../../assets/resources/config/BoardInstance.json) |
| [Art · 资源键](Datas/Art_资源键.xlsx) | `artId` | 653 | 稳定资源ID、中文标签、分包及计划或生效加载键 | [JSON](../../assets/resources/config/Art.json) |
| [Cuisine · 菜系](Datas/Cuisine_菜系.xlsx) | `id` | 8 | 八系顺序与席印、手艺合页阈值 | [JSON](../../assets/resources/config/Cuisine.json) |
| [Route · 地方路线](Datas/Route_地方路线.xlsx) | `id` | 16 | 地方路线、封面、可选的正篇结算推荐位（四桌开局任选） | [JSON](../../assets/resources/config/Route.json) |
| [Journal · 寻艺手记](Datas/Journal_寻艺手记.xlsx) | `id` | 24 | 盖碗、谜面、关键线索、完整揭底、特写及首过来源 | [JSON](../../assets/resources/config/Journal.json) |
| [MenuCard · 正式菜卡](Datas/MenuCard_正式菜卡.xlsx) | `dishId` | 160 | 正式菜的版本、场景、档次、发现方式、识别点、文案、关联菜与资料索引 | [JSON](../../assets/resources/config/MenuCard.json) |
| [Mode · 玩法模式](Datas/Mode_玩法模式.xlsx) | `id` | 3 | 正篇、风味寻访与黑暗挑战 | [JSON](../../assets/resources/config/Mode.json) |
| [Backdrop · 界面底图](Datas/Backdrop_界面底图.xlsx) | `id` | 4 | 四个界面与背景图的引用 | [JSON](../../assets/resources/config/Backdrop.json) |
| [EventGoal · 三同组目标](Datas/EventGoal_三同组目标.xlsx) | `levelId` | 2 | 按实际三同消除事件计组的额外必选目标 | [JSON](../../assets/resources/config/EventGoal.json) |
| [AlbumRule · 图鉴回访](Datas/AlbumRule_图鉴回访.xlsx) | `id` | 1 | 收齐24道寻艺后的八地回访入口 | [JSON](../../assets/resources/config/AlbumRule.json) |
| [CookbookChallenge · 图鉴加做](Datas/CookbookChallenge_图鉴加做.xlsx) | `levelId` | 24 | 正篇关卡、加做料理及实发基础食材 | [JSON](../../assets/resources/config/CookbookChallenge.json) |
| [Localization · 多语言](Datas/Localization_多语言.xlsx) | `id` | 3213 | 界面、教程、食材、菜品和动态提示的三语文案 | [JSON](../../assets/resources/config/Localization.json) |

### QA · 回放与覆盖（4 张）

| 源表 | 主键 | 行 | 用途 | 导出 |
|---|---|---:|---|---|
| [LevelWitness · 关卡路径](Datas/LevelWitness_关卡路径.xlsx) | `levelId+stepIndex` | 6497 | 187关按顺序执行的点击、连划和确认实例 | [JSON](json/QA/LevelWitness.json) |
| [LevelCheck · 关卡校验](Datas/LevelCheck_关卡校验.xlsx) | `levelId` | 187 | 回放获得的峰值、目标数、用步与结果 | [JSON](json/QA/LevelCheck.json) |
| [CandidateIndex · 精确候选索引](Datas/CandidateIndex_精确候选索引.xlsx) | `recipeId` | 254 | 每个正式、备料、支线配方的精确料组索引 | [JSON](json/QA/CandidateIndex.json) |
| [CoverageSummary · 覆盖范围](Datas/CoverageSummary_覆盖范围.xlsx) | `size` | 3 | 大料池理论分母、完整匹配数与小池穷举范围 | [JSON](json/QA/CoverageSummary.json) |

### DOC · 来源与审稿（10 张）

| 源表 | 主键 | 行 | 用途 | 导出 |
|---|---|---:|---|---|
| [Overview · 总览](Datas/Overview_总览.xlsx) | `metric` | 8 | 内容规模与策划目标 | [JSON](json/DOC/Overview.json) |
| [WorkbookGuide · 使用说明](Datas/WorkbookGuide_使用说明.xlsx) | `topic` | 7 | 编辑与导出流程 | [JSON](json/DOC/WorkbookGuide.json) |
| [FieldEnum · 字段枚举](Datas/FieldEnum_字段枚举.xlsx) | `enumName+value` | 260 | 逐表逐字段允许的枚举 | [JSON](json/DOC/FieldEnum.json) |
| [DataDictionary · 数据字典](Datas/DataDictionary_数据字典.xlsx) | `sheet+fieldName` | 374 | 字段类型、中文释义、必填性、主键、引用与枚举 | [JSON](json/DOC/DataDictionary.json) |
| [ArtSource · 美术源文件](Datas/ArtSource_美术源文件.xlsx) | `artId` | 653 | CSV相对原图、SHA-256、实测规格、目标位置、导入及加载状态 | [JSON](json/DOC/ArtSource.json) |
| [MenuEvidence · 菜单逐行对照](Datas/MenuEvidence_菜单逐行对照.xlsx) | `dishId` | 160 | PDF页、表内行、原始菜名地点与逐槽代表料 | [JSON](json/DOC/MenuEvidence.json) |
| [CultureSource · 文化出处](Datas/CultureSource_文化出处.xlsx) | `id` | 39 | PDF链接注释地址、锚文本与资料覆盖范围 | [JSON](json/DOC/CultureSource.json) |
| [ContentNote · 内容处理记录](Datas/ContentNote_内容处理记录.xlsx) | `id` | 24 | 旧ID沿用、别名、共享图与末步之外的材料 | [JSON](json/DOC/ContentNote.json) |
| [Integration · 接入合同](Datas/Integration_接入合同.xlsx) | `id` | 8 | 尚待处理的字段、事件、影响关卡和程序入口 | [JSON](json/DOC/Integration.json) |
| [PageNote · 食单原文](Datas/PageNote_食单原文.xlsx) | `page` | 24 | 24个菜单页的食单正文与手记原文 | [JSON](json/DOC/PageNote.json) |

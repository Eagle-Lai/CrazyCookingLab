import { Label, Node, screen, Slider, Sprite, UITransform, view, Widget } from 'cc';
import type { Level, Recipe } from '../domain/Config';
import type { LabApp } from './LabApp';
import { categories, drawFeedback } from './Presentation';
import { palette, View } from './Kit';

const chapters = ['料理基础实验', '组合研究', '特殊实验'];
const rarities = { COMMON: '普通', UNCOMMON: '少见', RARE: '稀有', EPIC: '史诗', LEGENDARY: '传说' };
export function bindNavigation(app: LabApp): void {
    const nav = app.kit.mount('Navigation', app.screen.at('SafeArea'));
    for (const [name, id] of [['Home', 'UI02'], ['Book', 'UI18']] as const) {
        const selected = app.page.id === id;
        nav.button(name, () => app.selectTab(id), undefined, selected ? palette.cinnabar : palette.paper);
        nav.show(name + '/Mark', selected);
    }
}
export function fitFrontPage(app: LabApp, top: number, bottom: number): void {
    const v = app.screen, root = v.root.getComponent(UITransform);
    const { width, height } = screen.windowSize;
    if (!width || !height) return;
    // Use the phone width in portrait and keep a centered portrait canvas on desktop.
    const worldWidth = width / view.getScaleX(), worldHeight = height / view.getScaleY();
    const scale = width < height ? worldWidth / root.width : worldHeight / 812;
    const pageHeight = worldHeight / scale;
    app.uiRoot.setScale(scale, scale, 1);
    app.uiRoot.setPosition(-root.width * scale / 2, worldHeight / 2, 0);
    root.setContentSize(root.width, pageHeight);
    v.at('Backdrop').getComponent(UITransform).setContentSize(root.contentSize);
    const photo = v.at('Backdrop/Artwork');
    const original = photo.getComponent(Sprite).spriteFrame.originalSize;
    const cover = Math.max(root.width / original.width, pageHeight / original.height);
    const w = original.width * cover, h = original.height * cover;
    photo.getComponent(UITransform).setContentSize(w, h);
    // Keep the bite in the open middle of a short screen, above the controls.
    const cropY = app.page.id === 'UI02' ? .55 : .05;
    photo.setPosition((root.width - w) / 2, (h - pageHeight) * cropY, 0);
    const shade = v.at('Backdrop').getChildByName('HeaderShade');
    if (shade) shade.getComponent(UITransform).height = top + (app.page.id === 'UI01' ? 125 : 170);

    const safe = v.at('SafeArea');
    safe.setPosition(0, -top, 0);
    const safeHeight = pageHeight - top - bottom;
    safe.getComponent(UITransform).setContentSize(root.width, safeHeight);
    if (app.page.id === 'UI01') {
        const loading = v.at('SafeArea/Loading');
        loading.setPosition(20, loading.getComponent(UITransform).height + 12 - safeHeight, 0);
        return;
    }
    v.at('SafeArea/Navigation').setPosition(20, 55 - safeHeight, 0);
    if (app.page.id === 'UI02') {
        v.at('SafeArea/Controls').getComponent(Widget).updateAlignment();
    } else {
        const list = v.at('SafeArea/Recipes');
        const height = Math.max(1, safeHeight + list.position.y - 65);
        list.getChildByName('Viewport').getComponent(UITransform).height = height;
        list.getComponent(UITransform).height = height;
    }
}
function home(app: LabApp): void {
    const { screen: v, progress, config } = app;
    const controls = new View(app.kit, v.at('SafeArea/Controls'));
    const header = new View(app.kit, v.at('SafeArea/Header'));
    const current = progress.current,
        saved = progress.profile.active && progress.profile.active.levelMode !== 'dark';
    controls.button(
        'Campaign/Enter',
        () => (saved ? app.go('UI24') : app.go('UI05', current.levelId)),
        saved ? '继续未完成的实验' : '开始第 ' + current.sortIndex + ' 关',
    );
    const recipes = Array.from(config.recipes.values()).filter((r) => r.enabled);
    for (const [path, n, total] of [
        ['CampaignProgress', Object.keys(progress.profile.completedLevels).length, config.levels.length],
        ['Collection', recipes.filter((r) => progress.discovered(r.recipeId)).length, recipes.length],
    ] as const) {
        header.text(path + '/Count', n + ' / ' + total);
        header.bar(path + '/Progress', n / total);
    }
    bindExperiments(app, controls);
    controls.button('Modes', () => app.go('UI03'));
    controls.button('Settings', () => app.go('UI21'));
}
function modes(app: LabApp): void {
    const v = app.screen;
    v.image('Campaign/Artwork', 'dish/n002');
    v.image('Lab/Artwork', 'dish/n004');
    v.button('Campaign/Enter', () => app.go('UI04'));
    bindExperiments(app);
}

function bindExperiments(app: LabApp, v = app.screen): void {
    const resumeDark = app.progress.profile.active?.levelMode === 'dark';
    v.button('Lab/Enter', () => app.lab());
    v.button('Dark/Enter', () => app.go(resumeDark ? 'UI24' : 'UI25'), resumeDark ? '继续黑暗料理挑战' : undefined);
}
function levels(app: LabApp, dark: boolean): void {
    const { screen: v, config, progress, kit } = app;
    const mode = dark ? 'dark' : 'campaign';
    const pages = Math.ceil(config.levels.length / 12);
    app.chapter = Math.min(pages - 1, Math.max(0, app.chapter));
    const rows = dark
        ? progress.darkLevels
        : config.levels.slice(app.chapter * 12, (app.chapter + 1) * 12);
    v.show('Empty', rows.length === 0);
    v.show('Enter', rows.length > 0);
    const done = rows.filter((l) => progress.profile.completedLevels[l.levelId]).length;
    v.text('Chapter/Name', dark ? '离奇订单' : chapters[app.chapter]);
    v.text('Chapter/Count', '已完成 ' + done + ' / ' + rows.length);
    v.bar('Chapter/Progress', done / Math.max(1, rows.length));
    if (!dark) {
        const list = v.list('Tabs', pages * 114, true);
        for (let i = 0; i < pages; i++)
            kit.mount('ChapterTab', list.content, i * 114, 0).button(
                '',
                () => {
                    app.chapter = i;
                    app.render();
                },
                i * 12 + 1 + '–' + Math.min((i + 1) * 12, config.levels.length),
                i === app.chapter ? palette.cinnabar : palette.tan,
            );
    }
    const cols = dark ? 1 : 3,
        list = v.list('Levels', Math.ceil(rows.length / cols) * 100);
    rows.forEach((l, i) => {
        const card = kit.mount(
            dark ? 'DarkLevelCard' : 'LevelCard',
            list.content,
            (i % cols) * 117,
            Math.floor(i / cols) * 100,
        );
        const unlocked = progress.isUnlocked(l.levelId, mode),
            result = progress.profile.completedLevels[l.levelId];
        card.tint('', result ? palette.celadon : unlocked ? palette.gold : palette.tan);
        card.text('Index', String(l.sortIndex));
        card.text('Name', app.levelTitle(l));
        card.text('Status', result ? '★'.repeat(result.bestStars) : unlocked ? '可挑战' : '未解锁');
        kit.tap(card.root, () => (unlocked ? app.go('UI05', l.levelId, mode) : app.notify('请先完成主线前置关卡')));
    });
    if (dark) {
        const next = rows.find(l => !progress.profile.completedLevels[l.levelId]) ?? rows[0];
        if (next) v.button('Enter', () => app.go('UI05', next.levelId, mode), '挑战第 ' + next.sortIndex + ' 关');
    }
    else
        v.button('Enter', () => {
            app.chapter = Math.floor((progress.current.sortIndex - 1) / 12);
            app.render();
        });
}
function brief(app: LabApp, level: Level): void {
    const { screen: v, config } = app;
    const goals = config.objectives.get(level.levelId),
        target = config.items.get(goals[0].targetId);
    const recipe = config.recipes.get(target?.recipeId);
    v.text('Order/Index', (app.page.levelMode === 'dark' ? '黑暗料理挑战' : '主线') + ' · 第 ' + level.sortIndex + ' 关');
    v.text('Order/Name', app.levelTitle(level));
    v.image('Order/Artwork', target && !(recipe && app.hidden(recipe)) ? target.iconKey : 'unknown');
    const list = v.list('Goals', goals.length * 49);
    goals.forEach((g, i) => {
        const row = app.kit.mount('OrderRow', list.content, 0, i * 49);
        row.text('Name', app.objective(g));
        row.text('Count', '×' + g.count);
    });
    const stock = Array.from(config.tools.values())
        .filter((t) => level.toolStocks[t.toolId] > 0)
        .map((t) => t.name + ' ×' + level.toolStocks[t.toolId])
        .join('、');
    v.text(
        'Conditions/Rules',
        [
            '收集槽  ' + level.trayCapacity + ' 格  ·  棋盘 ' + level.boardItemCount + ' 件',
            (level.moveLimit ? level.moveLimit + ' 步' : '不限步') +
                '  ·  ' +
                (level.timeLimitSeconds ? level.timeLimitSeconds + ' 秒' : '不限时'),
            '机制  ' + level.mechanismIds.map((id) => config.mechanisms.get(id).name).join('、'),
            '道具  ' + (stock || '本关未配备'),
            level.requireBoardEmpty ? '交单前需要清空棋盘' : '完成订单即可交付',
        ].join('\n'),
    );
    v.button('Start', () => app.beginLevel(level.levelId));
}
function book(app: LabApp): void {
    const { config, progress } = app;
    const v = new View(app.kit, app.screen.at('SafeArea'));
    v.button('Help', () => app.go('UI22'));
    const all = Array.from(config.recipes.values()).filter((r) => r.enabled || progress.discovered(r.recipeId));
    const enabled = all.filter((r) => r.enabled),
        found = enabled.filter((r) => progress.discovered(r.recipeId)).length;
    v.text('Collection/Count', '已发现料理  ' + found + ' / ' + enabled.length);
    v.bar('Collection/Progress', found / enabled.length);
    v.search(app.bookSearch, (query) => {
        app.bookSearch = query;
        app.bookScroll = 0;
        app.render();
    });
    for (const [path, id] of [
        ['All', ''],
        ['Normal', 'NORMAL'],
        ['Odd', 'ODD'],
        ['Dark', 'DARK'],
    ])
        v.button(
            path,
            () => {
                app.bookCategory = id;
                app.bookScroll = 0;
                app.render();
            },
            undefined,
            app.bookCategory === id ? palette.cinnabar : palette.paper,
        );
    const rows = all.filter(
        (r) =>
            (!app.bookCategory || r.category === app.bookCategory) &&
            (!app.bookSearch || (progress.discovered(r.recipeId) && r.name.includes(app.bookSearch))),
    );
    v.show('Empty', !rows.length);
    v.virtual(
        'Recipes',
        rows.length,
        2,
        138,
        app.bookScroll,
        (i, parent) => {
            const r = rows[i],
                known = progress.discovered(r.recipeId);
            const card = app.kit.mount('RecipeCard', parent, (i % 2) * 175, Math.floor(i / 2) * 138);
            if (known) card.image('Artwork', config.item(r.outputDishId).iconKey);
            card.text('Name', known ? r.name : '未知料理');
            card.text('Category', categories[r.category]);
            if (known) card.tint('Mat', palette.gold);
            app.kit.tap(card.root, () => app.go(known ? 'UI19' : 'UI20', r.recipeId));
            return card.root;
        },
        (y) => {
            app.bookScroll = y;
        },
    );
}
function detail(app: LabApp, recipe: Recipe): void {
    const { screen: v, config } = app;
    const known = app.progress.discovered(recipe.recipeId),
        dish = config.item(recipe.outputDishId);
    v.image('Hero/Artwork', known ? dish.iconKey : 'unknown');
    v.text('Category', categories[recipe.category]);
    v.text('Name', known ? dish.name : '未知料理');
    const focus: string[] = [];
    const rows = [];
    if (known) {
        v.text(
            'Description',
            (rarities[dish.rarity] ?? dish.rarity) +
                ' · ' +
                dish.score +
                ' 分 · ' +
                (dish.canBeRecipeInput ? '可用于后续合成' : '成品'),
        );
        for (const slot of config.slots.get(recipe.recipeId)) {
            const input = config.items.get(slot.selector);
            const name = (id: string) => {
                const item = config.item(id);
                return item.recipeId && !app.progress.discovered(item.recipeId) ? '未知中间料理' : item.name;
            };
            const options =
                slot.selectorType === 'TAG'
                    ? Array.from(config.items.values())
                          .filter(
                              (item) =>
                                  config.itemTags.get(item.id)?.has(slot.selector) &&
                                  item.canBeRecipeInput &&
                                  item.enabled !== false &&
                                  slot.requiredStates.every((id) => item.defaultStates.includes(id)) &&
                                  !slot.forbiddenStates.some((id) => item.defaultStates.includes(id)) &&
                                  !recipe.forbiddenTags.some((id) => config.itemTags.get(item.id)?.has(id)),
                          )
                          .map((i) => i.id)
                    : slot.alternativeIds;
            focus.push(...(input ? [input.id] : []), ...options);
            const states = (ids: string[]) => ids.map((id) => config.states.get(id).name).join('、');
            rows.push({
                title: (input ? name(input.id) : config.tags.get(slot.selector).name) + ' × ' + slot.count,
                body: [
                    options.length && '可选食材  ' + options.map(name).join('、'),
                    slot.requiredStates.length && '要求  ' + states(slot.requiredStates),
                    slot.forbiddenStates.length && '排除  ' + states(slot.forbiddenStates),
                ]
                    .filter(Boolean)
                    .join(' · '),
                source: input?.recipeId,
            });
        }
        const effects = Array.from(new Set([...(dish.effectIds ?? []), ...recipe.effectIds]));
        if (effects.length)
            rows.push({ title: '料理效果', body: effects.map((id) => config.effects.get(id).name).join('、') });
    } else {
        v.text('Description', '首次制作后收录完整配方。');
        rows.push({ title: '实验线索', body: recipe.hiddenHint || '尝试组合不同的食材。' });
    }
    const list = v.list('Slots', 0);
    let nextY = 0;
    rows.forEach((row) => {
        const card = app.kit.mount('SlotRow', list.content, 0, nextY);
        card.text('Title', row.title);
        const body = card.at('Body'),
            bounds = body.getComponent(UITransform),
            label = body.getComponent(Label);
        const content = row.body || '按配方选取食材';
        const lines = Math.ceil(content.length / Math.max(1, Math.floor(bounds.width / label.fontSize)));
        const extra = Math.max(0, lines * label.lineHeight - bounds.height);
        bounds.height += extra;
        card.root.getComponent(UITransform).height += extra;
        nextY += card.root.getComponent(UITransform).height + 7;
        card.text('Body', content);
        if (row.source && !app.pages.some((p) => p.key === row.source))
            app.kit.tap(card.root, () =>
                app.go(app.progress.discovered(row.source) ? 'UI19' : 'UI20', row.source),
            );
    });
    v.list('Slots', nextY);
    v.button('Enter', () => app.lab(focus));
}

function result(app: LabApp): void {
    const { screen: v, session: g } = app,
        stars = app.progress.stars(g);
    v.text('Report/Stars', '★'.repeat(stars) + '☆'.repeat(3 - stars));
    v.text('Report/Score', g.data.score + ' 分');
    v.text('Report/Level', '第 ' + g.level.sortIndex + ' 关 · ' + app.levelTitle(g.level));
    const last = app.config.recipes.get(g.data.discoveries[g.data.discoveries.length - 1]);
    if (last) v.image('Report/Artwork', app.config.item(last.outputDishId).iconKey);
    const list = v.list('Goals', g.objectives.length * 48);
    g.objectives.forEach((goal, i) => {
        const row = app.kit.mount('OrderRow', list.content, 0, i * 48);
        row.text('Name', app.objective(goal));
        row.text('Count', Math.min(goal.count, g.data.progress[goal.objectiveId]) + '/' + goal.count);
    });
    v.text('Discoveries', '本局新增图鉴 ' + app.discoveryCount);
    const mode = g.data.levelMode ?? 'campaign';
    const levels = mode === 'dark' ? app.progress.darkLevels : app.config.levels;
    const next = levels[levels.indexOf(g.level) + 1];
    v.button(
        'Next',
        () => (next ? app.replace('UI05', next.levelId, mode) : app.leave()),
        next ? '下一关 · 第 ' + next.sortIndex + ' 关' : '返回关卡选择',
    );
    v.button('Levels', () => app.leave());
    v.button('Replay', () => app.restart());
}
function settings(app: LabApp): void {
    const v = app.screen;
    for (const id of [
        'musicOn',
        'sfxOn',
        'hapticsOn',
        'reducedMotion',
        'tutorialEnabled',
        'highContrast',
    ] as const)
        v.button(
            'Preferences/' + id,
            id === 'hapticsOn' && !app.canVibrate ? undefined : () => app.changeSetting(id, !app.settings[id]),
            app.settings[id] ? '开启' : '关闭',
            app.settings[id] ? palette.jade : palette.tan,
        );
    v.show('Preferences/HapticsNote', !app.canVibrate);
    const node = v.at('Preferences/Volume'),
        slider = node.getComponent(Slider);
    slider.progress = app.settings.masterVolume;
    node.on('slide', () => app.previewVolume(slider.progress));
    const save = () => app.changeSetting('masterVolume', slider.progress);
    node.on(Node.EventType.TOUCH_END, save);
    slider.handle.node.on(Node.EventType.TOUCH_END, save);
    v.button('HelpLink', () => app.go('UI22'));
    v.button('About', () => app.go('UI28'));
}
function help(app: LabApp): void {
    const rows = [
        [
            '叠层与三同',
            '先观察露出的食材和下层缺口。上层移走后，被它遮挡的食材才可选。收齐 ' +
                app.config.number('tripleCount') +
                ' 份同种且匹配状态相同的食材会自动消除。',
        ],
        ['料理合成', '槽内满足配方时，可选择并确认制作。每道料理占一格，部分料理还能继续用于另一道订单。'],
        [
            '连划备料',
            '从一份表层食材滑到上下左右相邻的食材。连划的食材与槽中食材凑成三同就自动消除，凑成配方则由你确认。限步关每次有效连划少用一步。',
        ],
        [
            '留出周转槽',
            '先想好下一组要消除什么。散拿不同种类会占满收集槽。需要清空棋盘的订单，要兼顾交单原料和剩余三同。',
        ],
        ['特殊状态', '冰封食材需先解冻。变质食材不能参与三同或料理合成。长按食材可查看状态。'],
        ['料理发现', '隐藏配方先给出类别与线索。首次成功制作后，图鉴会收录完整菜谱。'],
        ['订单与道具', '点击前查看步数和道具库存。有候选料理时，即使槽已满仍可确认合成。'],
    ];
    const list = app.screen.list('Topics', rows.length * 114);
    rows.forEach(([title, body], i) => {
        const row = app.kit.mount('HelpRow', list.content, 0, i * 114);
        row.text('Title', title);
        row.text('Body', body);
    });
    app.screen.button('Return', () => app.back());
}
export function renderPage(app: LabApp): void {
    const v = app.screen,
        id = app.page.id;
    if (v.root.getChildByName('Back')) v.button('Back', () => app.back());
    if (v.root.getChildByName('Help')) v.button('Help', () => app.go('UI22'));
    switch (id) {
        case 'UI01':
            v.text('SafeArea/Loading/Percent', Math.round((app.loadedCount / 20) * 100) + '%');
            v.bar('SafeArea/Loading/Progress', app.loadedCount / 20);
            break;
        case 'UI02':
            home(app);
            break;
        case 'UI03':
            modes(app);
            break;
        case 'UI04':
        case 'UI25':
            levels(app, id === 'UI25');
            break;
        case 'UI05':
            brief(app, app.config.levelIndex.get(app.page.key));
            break;
        case 'UI16':
            result(app);
            break;
        case 'UI18':
            book(app);
            break;
        case 'UI19':
        case 'UI20':
            detail(app, app.config.recipes.get(app.page.key));
            break;
        case 'UI21':
            settings(app);
            break;
        case 'UI22':
            help(app);
            break;
        case 'UI24': {
            const s = app.progress.profile.active,
                level = app.config.levelIndex.get(s?.levelId);
            v.text(
                'Record/Level',
                level ? '第 ' + level.sortIndex + ' 关 · ' + app.levelTitle(level) : '旧版实验',
            );
            if (app.restoredError) v.text('Record/Message', app.restoredError);
            v.button('Record/Resume', s && !app.restoredError ? () => app.resumeSnapshot(s) : undefined);
            v.button('Record/Restart', () =>
                level
                    ? app.confirm('重新开始实验？', () => app.startLevel(level.levelId, undefined, s.levelMode))
                    : app.confirm('放弃旧实验记录？', () => app.discardActive()),
            );
            v.button('Home', () => app.home());
            break;
        }
        case 'UI28': {
            v.image('Lab/Logo', 'dish/n002');
            v.text('Lab/Version', '游戏 1.0.0 · 配置 ' + app.config.version);
            v.button('HelpLink', () => app.go('UI22'));
            for (const [name, key] of [
                ['Materials', 'materials'],
                ['Privacy', 'privacy'],
            ])
                v.button(name, () => app.replace('UI28', app.page.key === key ? undefined : key));
            v.text(
                'Details',
                app.page.key === 'materials'
                    ? '食材、料理和首页插画依据项目设计稿制作，音效为项目内合成素材。'
                    : app.page.key === 'privacy'
                      ? '游戏进度、图鉴和设置保存在当前设备。'
                      : '',
            );
            break;
        }
        case 'UI29':
            v.text('Problem/Message', app.errorMessage);
            v.button('Problem/Retry', () => app.retry());
            v.show('Problem/Home', !!app.progress && !app.savePending);
            v.button('Problem/Home', () => app.home());
            break;
    }
    drawFeedback(app);
}

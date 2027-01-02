import { language, languageName, languages, matchesDish, phrase, t } from './Language';
import { Color, instantiate, Label, Mask, Node, ScrollView, Slider, Sprite, UITransform, Vec2, Widget } from 'cc';
import { darkGroups, TABLES, type Level, type Recipe } from '../domain/Config';
import type { LabApp } from './LabApp';
import { drawFeedback } from './Presentation';
import { palette, View } from './Kit';
import { renderGame } from './GameView';
import { renderCourse } from './GuidedStove';
import { collectionNames, ingredients, trialCaptions } from './Cookbook';
import { cultureSources } from './CultureSources';
import { platform } from './Platform';
import { openTutorial, tutorialEntry } from './Tutorial';
export function bindNavigation(app: LabApp): void {
    const nav = app.kit.mount('Navigation', app.screen.at('SafeArea'));
    for (const [name, id] of [['Home', 'UI02'], ['Book', 'UI18']] as const) {
        const selected = app.page.id === id;
        nav.button(name, () => app.selectTab(id), undefined, selected ? palette.honey : palette.vermilion);
        nav.show(name + '/Mark', selected);
    }
}
export function fitFrontPage(app: LabApp, top: number, bottom: number): void {
    const v = app.screen, root = v.root.getComponent(UITransform);
    const embedded = v.root.parent !== app.kit.root;
    const pageHeight = embedded ? 812 : app.uiRoot.getComponent(UITransform).height;
    if (embedded) { top = 29; bottom = 18; }
    root.setContentSize(root.width, pageHeight);
    v.at('Backdrop').getComponent(UITransform).setContentSize(root.contentSize);
    const shade = v.at('Backdrop/HeaderShade');
    const headerHeight = top + (app.page.id === 'UI02' ? 96 : 105);
    shade.getComponent(UITransform).height = headerHeight;
    const photo = v.at('Backdrop/Artwork');
    const safe = v.at('SafeArea');
    safe.setPosition(0, -top, 0);
    const safeHeight = pageHeight - top - bottom;
    safe.getComponent(UITransform).setContentSize(root.width, safeHeight);
    if (app.page.id === 'UI18') {
        photo.getComponent(UITransform).setContentSize(root.contentSize);
        photo.setPosition(0, 0, 0);
    } else {
        const original = photo.getComponent(Sprite).spriteFrame.originalSize;
        const controls = app.page.id === 'UI02' ? v.at('SafeArea/Controls') : null;
        controls?.getComponent(Widget).updateAlignment();
        const photoBottom = controls ? top - controls.position.y : pageHeight;
        const photoHeight = Math.max(1, photoBottom - headerHeight);
        const cover = Math.max(root.width / original.width, photoHeight / original.height) * (controls ? 1.22 : 1);
        const w = original.width * cover, h = original.height * cover;
        photo.getComponent(UITransform).setContentSize(w, h);
        // Frame the torn pork and leave the spoon's sauce surface visible above the controls.
        const overflow = h - photoHeight;
        const cropTop = controls ? Math.max(0, Math.min(overflow, h * (1251 / 1774) - photoHeight * .92)) : overflow * .55;
        photo.setPosition((root.width - w) / 2, -headerHeight + cropTop, 0);
    }
    if (app.page.id === 'UI01') {
        const loading = v.at('SafeArea/Loading');
        loading.setPosition(20, loading.getComponent(UITransform).height + 12 - safeHeight, 0);
        return;
    }
    v.at('SafeArea/Navigation').setPosition(20, 55 - safeHeight, 0);
    if (app.page.id === 'UI18') {
        const list = v.at('SafeArea/Recipes');
        const height = Math.max(1, safeHeight + list.position.y - 65);
        list.getChildByName('Viewport').getComponent(UITransform).height = height;
        list.getComponent(UITransform).height = height;
    }
}

function featuredDishes(app: LabApp): { main: string; local: string } {
    const { config, progress } = app;
    const firstRoute = config.routes.values().next().value;
    const firstTable = config.levelsByRoute.get(firstRoute.id)[0];
    const art = (level: Level) => {
        const goal = config.objectives.get(level.levelId).find(row => row.type === 'CRAFT_DISH');
        return goal ? config.itemArt(goal.targetId) : '';
    };
    return { main: art(progress.mainLevels[0]), local: art(firstTable) || config.artKey(firstRoute.coverArtId) };
}

function home(app: LabApp): void {
    const { screen: v, progress, config } = app;
    const controls = new View(app.kit, v.at('SafeArea/Controls'));
    tutorialEntry(app, controls.root, 16, -50, '？ 新手教程');
    const current = progress.current, saved = progress.profile.active || progress.profile.legacyActive;
    controls.button('Campaign/Enter',
        () => saved ? app.go('UI24') : progress.mainComplete ? app.go('UI04') : app.go('UI05', current.levelId),
        saved ? '继续未完成的食单' : progress.mainComplete ? '正篇已完成 · 重玩' : phrase('继续正篇 · 第 {0} 关', current.position));
    const done = progress.mainLevels.filter(level => progress.profile.completedLevels[level.levelId]).length;
    for (const [path, n, total] of [
        ['CampaignProgress', done, progress.mainLevels.length], ['Collection', progress.collectionCount('FORMAL'), config.menu.size],
    ] as const) {
        controls.text(path + '/Count', n + ' / ' + total);
        controls.bar(path + '/Progress', n / total);
    }
    const local = instantiate(controls.at('LevelSelect'));
    local.name = 'Local';
    controls.root.addChild(local);
    local.setPosition(133, controls.at('LevelSelect').position.y);
    controls.text('Local/Enter/Title', config.modes.get('LOCAL').name);
    const dishes = featuredDishes(app);
    controls.food('Local/Enter/Artwork', dishes.local);
    controls.food('LevelSelect/Enter/Artwork', dishes.main);
    controls.food('Dark/Enter/Artwork', config.itemArt('LAB_03'));
    controls.button('Local/Enter', () => app.go('UI04', undefined, 'LOCAL'), '八系各有两路');
    controls.button('LevelSelect/Enter', () => app.go('UI04'), '全部关卡任选');
    controls.button('Dark/Enter', () => app.go('UI25'), language === 'en' ? '挑战黑暗订单' : config.modes.get('DARK').name);
    controls.button('Modes', () => app.go('UI03'));
    controls.button('Settings', () => app.go('UI21'));
}

function modes(app: LabApp): void {
    const { screen: v, config } = app;
    const dishes = featuredDishes(app);
    const cards = [
        ['Campaign', 'MAIN', dishes.main, () => app.go('UI04')],
        ['Local', 'LOCAL', dishes.local, () => app.go('UI04', undefined, 'LOCAL')],
        ['Dark', 'DARK', config.itemArt('LAB_03'), () => app.go('UI25')],
    ] as const;
    cards.forEach(([path, id, art, enter], i) => {
        const mode = config.modes.get(id);
        place(v.at(path), 16, 125 + i * 224, 343, 216);
        place(v.at(path + '/Artwork'), 4, 4, 148, 208);
        place(v.at(path + '/Title'), 165, 28, 166, 36);
        place(v.at(path + '/Description'), 165, 73, 166, 62);
        place(v.at(path + '/Enter'), 164, 153, 168, 46);
        v.text(path + '/Title', mode.name);
        v.text(path + '/Description', mode.entry);
        v.food(path + '/Artwork', art);
        v.button(path + '/Enter', enter, phrase('进入{0}', mode.name));
    });
}

function tabstrip(app: LabApp, v: View, path: string, names: string[], selected: number, change: (i: number) => void): void {
    const width = v.at(path).getComponent(UITransform).width;
    const pitch = language !== 'en' && names.length <= 6 ? Math.min(114, width / names.length) : 114;
    const list = v.list(path, names.length * pitch, true);
    names.forEach((name, i) => {
        const tab = app.kit.mount('ChapterTab', list.content, i * pitch, 0);
        if (pitch < 114) {
            tab.root.getComponent(UITransform).width = pitch - 4;
            const caption = tab.at('Caption');
            caption.getComponent(UITransform).width = pitch - 8;
            const label = caption.getComponent(Label);
            label.enableWrapText = false;
            label.overflow = Label.Overflow.SHRINK;
        }
        tab.button('', () => {
            change(i);
            app.render();
        }, name, i === selected ? palette.vermilion : palette.tan);
    });
    const x = Math.max(0, Math.min((selected - 1) * pitch, names.length * pitch - width));
    list.scrollToOffset(new Vec2(x, 0), 0);
}

function imageNode(v: View, name: string, key: string, x: number, y: number, width: number, height: number, cover = false): void {
    const node = new Node(name);
    node.layer = v.root.layer;
    v.root.addChild(node);
    const box = node.addComponent(UITransform);
    box.setAnchorPoint(0, 1);
    box.setContentSize(width, height);
    node.setPosition(x, -y);
    const sprite = node.addComponent(Sprite);
    sprite.sizeMode = Sprite.SizeMode.CUSTOM;
    if (cover || key.startsWith('dish/') || key.startsWith('food/')) v.food(name, key);
    else v.containedImage(name, key, '');
}
function place(node: Node, x: number, y: number, width: number, height: number): void {
    node.setPosition(x, -y);
    node.getComponent(UITransform).setContentSize(width, height);
}

function caption(v: View, source: string, name: string, value: string): Node {
    const node = instantiate(v.at(source));
    node.name = name;
    v.root.addChild(node);
    const label = node.getComponent(Label);
    label.overflow = Label.Overflow.SHRINK;
    label.string = t(value);
    return node;
}

function levelCard(app: LabApp, host: Node, index: number, pitch: number, art: string[], title: string,
    info: string, status: string, tap: () => void): Node {
    const card = app.kit.mount('DarkLevelCard', host, 0, index * pitch);
    const height = pitch - 6, width = card.root.getComponent(UITransform).width;
    const landscape = height > 170;
    card.root.getComponent(UITransform).height = height;
    const cover = card.at('Cover');
    const left = landscape ? 0 : 78;
    const split = art.length > 1 ? Math.round(width * .74) : width;
    place(cover, left, 0, split - left, height);
    card.food('Cover', art[0] || 'spiceCounter');
    if (split < width) {
        const second = instantiate(cover);
        second.name = 'SecondDish';
        card.root.addChild(second);
        second.setSiblingIndex(cover.getSiblingIndex() + 1);
        place(second, split + 2, 0, width - split - 2, height);
        card.food('SecondDish', art[1]);
    }
    place(card.at('Lacquer'), 0, 0, width, height);
    const contentTop = Math.floor((height - 90) / 2);
    for (const [name, value, y, h] of [
        ['Index', title, 0, 30], ['Name', info, 31, 35], ['Status', status, 69, 20],
    ] as const) {
        place(card.at(name), 12, contentTop + y, 166, h);
        if (language === 'en' && name === 'Name') card.at(name).getComponent(Label).lineHeight = 14;
        card.text(name, value);
    }
    place(card.at('BottomRule'), 0, height - 1, width, 1);
    app.kit.tap(card.root, tap);
    return card.root;
}

const darkTabNames = ['全部', ...darkGroups];
const darkNotes = [
    '各地有各地的家常味。选「南北差异」看看同种食物的两种吃法，也可以尝尝厨房的试作。',
    '豆腐脑浇咸卤还是淋糖水？南北各有家常吃法，同城也有不同口味。图鉴可翻看另一种做法。',
    '同一道菜，有人从小吃惯，有人第一次尝。点开食单，看看当地怎样吃。',
    '厨房试作 · 看甜、咸、酸、辣怎样在同一口里相遇。',
    '厨房试作 · 留意第一口是脆是软，咬开里面又是什么口感。',
    '厨房试作 · 先闻一闻，再尝尝哪种香气留得最久。',
];

function darkNote(v: View, source: string, tab: number, top: number): void {
    const note = caption(v, source, 'TastingGuide', darkNotes[tab]);
    const label = note.getComponent(Label);
    label.fontSize = 14;
    label.lineHeight = 18;
    label.enableWrapText = true;
    label.color = new Color().fromHEX(palette.cinnabar);
    place(note, 16, top, 343, 40);
}

function pairOrder(app: LabApp, recipe: Recipe): number {
    const own = app.config.challengeByDish.get(recipe.outputDishId).position;
    const other = app.config.challengeByDish.get(recipe.partnerDishId).position;
    return Math.max(own, other);
}

function levels(app: LabApp, dark: boolean): void {
    const { screen: v, config, progress } = app;
    const mode = dark ? 'DARK' : app.page.mode === 'LOCAL' ? 'LOCAL' : 'MAIN';
    const local = mode === 'LOCAL';
    const route = local ? config.routes.get(app.page.key) : undefined;
    const cuisines = config.orderedCuisines;
    const chapter = local ? app.localChapter : app.chapter;
    const cuisine = cuisines[chapter];
    const routes = local ? Array.from(config.routes.values()).filter(row => row.cuisineId === cuisine?.id)
        .sort((a, b) => a.sortIndex - b.sortIndex) : [];
    const darkRecipe = (level: Level) => config.recipesByDish.get(
        config.objectives.get(level.levelId).find(goal => goal.type === 'CRAFT_DARK_DISH').targetId);
    const rows = dark ? progress.darkLevels.filter(level => !app.darkTab ||
        darkRecipe(level).darkGroup === darkGroups[app.darkTab - 1]) : route ? config.levelsByRoute.get(route.id) : local ?
        routes.flatMap(row => config.levelsByRoute.get(row.id)) :
        progress.mainLevels.filter(level => level.cuisineId === (cuisine?.id ?? null));
    if (dark && darkGroups[app.darkTab - 1] === '南北差异')
        rows.sort((a, b) => pairOrder(app, darkRecipe(a)) - pairOrder(app, darkRecipe(b)));
    const done = rows.filter(level => progress.profile.completedLevels[level.levelId]).length;
    v.text('Chapter/Name', dark ? (darkGroups[app.darkTab - 1] ?? '风味挑战') : route?.name ?? (cuisine?.name ?? '八系合席') + (local ? ' · 地方路线' : ''));
    v.text('Chapter/Count', phrase('已完成 {0} / {1}', done, rows.length));
    v.bar('Chapter/Progress', done / Math.max(1, rows.length));
    const region = !dark && (route ?? Array.from(config.routes.values()).find(row => row.cuisineId === cuisine?.id));
    v.food('Chapter/LocalScene', region ? config.artKey(region.coverArtId) : dark ? 'spiceCounter' : 'homeSignature');
    if (!dark && cuisine) {
        imageNode(v, 'CuisineSeal', config.artKey(cuisine.sealArtId), 175, 124, 22, 22);
    }
    v.show('Empty', !rows.length);
    if (!dark) v.text('Title', local ? '风味寻访' : '正篇食单');
    if (dark) {
        const list = v.at('Levels');
        const tabs = instantiate(list);
        tabs.name = 'DarkTabs';
        v.root.addChild(tabs);
        for (const node of [tabs, tabs.getChildByName('Viewport')]) node.getComponent(UITransform).height = 44;
        tabs.getComponent(ScrollView).horizontal = true;
        tabs.getComponent(ScrollView).vertical = false;
        const y = -list.position.y;
        tabstrip(app, v, 'DarkTabs', darkTabNames, app.darkTab, i => { app.darkTab = i; app.darkScroll = 0; });
        darkNote(v, 'Chapter/Count', app.darkTab, y + 44);
        list.setPosition(list.position.x, -y - 88);
        for (const node of [list, list.getChildByName('Viewport')]) node.getComponent(UITransform).height -= 88;
    } else {
        v.show('Tabs', !route);
        if (route) {
            const list = v.at('Levels');
            const extra = v.at('Tabs').position.y - list.position.y;
            list.setPosition(list.position.x, list.position.y + extra);
            for (const node of [list, v.at('Levels/Viewport')]) node.getComponent(UITransform).height += extra;
        } else {
            tabstrip(app, v, 'Tabs', [...cuisines.map(row => row.name), ...(!local ? ['八系合席'] : [])], chapter, i => {
                if (local) app.localChapter = i;
                else app.chapter = i;
            });
        }
    }
    const count = local && !route ? routes.length : rows.length;
    const viewport = v.at('Levels').getComponent(UITransform).height;
    const pitch = Math.max(108, Math.floor(viewport / Math.max(1, count)));
    const list = v.list('Levels', count * pitch);
    if (local && !route) {
        routes.forEach((row, i) => {
            const count = config.levelsByRoute.get(row.id).filter(level => progress.profile.completedLevels[level.levelId]).length;
            levelCard(app, list.content, i, pitch, [config.artKey(row.coverArtId)], row.name, phrase('四桌任选 · 已完成 {0}/4', count),
                '查看四桌食单', () => app.go('UI04', row.id, 'LOCAL'));
        });
        const next = rows.find(level => !progress.profile.completedLevels[level.levelId]) ?? rows[0];
        v.button('Enter', next ? () => app.go('UI05', next.levelId) : undefined, '开始风味寻访');
        return;
    }
    const renderLevel = (i: number, host: Node) => {
        const level = rows[i];
        const result = progress.profile.completedLevels[level.levelId];
        const orders = config.objectives.get(level.levelId).filter(goal => goal.type.startsWith('CRAFT'));
        const names = orders.map(goal => config.item(goal.targetId).name).join('、');
        const title = local ? phrase('第 {0} 桌', level.position) : dark ? level.name :
            phrase('第 {0} 关 · {1}', level.position, level.name);
        const info = dark ? darkRecipe(level).darkGroup + ' · ' + darkRecipe(level).originLabel :
            phrase(orders.length === 1 ? '单道菜' : '{0} · {1} 道', names, orders.length);
        return levelCard(app, host, i, pitch, orders.map(goal => config.itemArt(goal.targetId)), title,
            info,
            result ? '已完成 · ' + '★'.repeat(result.bestStars) + ' · ' + phrase('{0} 分', result.bestScore) :
                '可开始',
            () => app.go('UI05', level.levelId, mode));
    };
    if (dark) v.virtual('Levels', rows.length, 1, pitch, app.darkScroll, renderLevel, offset => { app.darkScroll = offset; });
    else rows.forEach((_, i) => renderLevel(i, list.content));
    const next = dark ? rows.find(level => !progress.profile.completedLevels[level.levelId]) ?? rows[0] : progress.current;
    v.button('Enter', route ? () => app.back() : () => app.go('UI05', next.levelId),
        route ? '返回地方路线' : dark ? '挑战 · ' + next.name : '继续正篇 · ' + next.name);
}

function miseEnPlace(app: LabApp, level: Level, recipe: Recipe | undefined, top: number): void {
    const { screen: v, config } = app;
    const materials = recipe && !app.hidden(recipe) ? ingredients(config, recipe).baseIds : [];
    const featured = materials.filter(id => level.ingredientPool.includes(id));
    const ids = (featured.length ? featured : level.ingredientPool).slice(0, 4);
    const strip = new View(app.kit, v.at('Mise'));
    strip.root.active = ids.length > 0;
    if (!ids.length) return;
    const height = 548 - top;
    place(strip.root, 16, top, 343, height);
    const gap = 4, width = (329 - gap * (ids.length - 1)) / ids.length;
    for (let i = 0; i < ids.length; i++) {
        const art = i ? instantiate(strip.at('Sample')) : strip.at('Sample');
        const name = i ? instantiate(strip.at('IngredientName')) : strip.at('IngredientName');
        if (i) {
            art.name = 'Sample' + i;
            name.name = 'IngredientName' + i;
            strip.root.addChild(art);
            strip.root.addChild(name);
        }
        const x = 7 + i * (width + gap);
        const twoLines = language === 'en' && ids.length >= 3;
        const captionHeight = twoLines ? 29 : 20;
        if (twoLines) {
            const label = name.getComponent(Label);
            label.enableWrapText = true;
            label.lineHeight = 14;
        }
        place(art, x, 24, width, height - 28 - captionHeight);
        place(name, x, height - captionHeight - 3, width, captionHeight);
        strip.food(art.name, config.itemArt(ids[i]));
        strip.text(name.name, config.item(ids[i]).name);
    }
}

function fitBriefNotes(v: View): void {
    const rules = v.at('Conditions/Rules'), box = rules.getComponent(UITransform), label = rules.getComponent(Label);
    const base = box.height;
    label.overflow = Label.Overflow.RESIZE_HEIGHT;
    label.updateRenderData(true);
    // 根据当前语言的换行高度调整主图。
    const gain = Math.max(-32, Math.min(56, Math.ceil(box.height - base)));
    label.overflow = Label.Overflow.SHRINK;
    box.height = base + gain;
    for (const path of ['Order/Name', 'Order/Index', 'Order/ArtworkRule', 'TaskTitle', 'Goals', 'Mise', 'Conditions']) {
        const node = v.at(path);
        node.setPosition(node.position.x, node.position.y + gain);
    }
    for (const path of ['Conditions/Rule', 'Conditions/Limits']) {
        const node = v.at(path);
        node.setPosition(node.position.x, node.position.y - gain);
    }
    v.at('Order').getComponent(UITransform).height -= gain;
    v.at('Order/Artwork').getComponent(UITransform).height -= gain;
    v.at('Conditions').getComponent(UITransform).height += gain;
}

function brief(app: LabApp, level: Level): void {
    const { screen: v, config, progress } = app;
    const goals = config.objectives.get(level.levelId);
    const first = goals.find(goal => goal.type.startsWith('CRAFT'));
    const order = config.menu.get(first?.targetId);
    const tasting = level.mode === 'DARK' && config.recipesByDish.get(first?.targetId);
    const event = config.eventGoals.get(level.levelId);
    const journal = config.journalsByLevel.get(level.levelId);
    const route = config.routes.get(level.routeId);
    const extra = config.cookbookChallenges.get(level.levelId);
    const selected = config.recipesByDish.get(app.page.cookbookDishId);
    v.text('Order/Index', route ? phrase('{0} · 第 {1} 桌', route.name, level.position) :
        level.mode === 'MAIN' ? phrase('正篇 · 第 {0} 关', level.position) : config.modes.get(level.mode).name);
    v.text('Order/Name', level.name);
    const goalPitch = 33, totalHeight = (goals.length + Number(!!event)) * goalPitch;
    const goalHeight = Math.min(99, totalHeight);
    for (const path of ['Goals', 'Goals/Viewport']) v.at(path).getComponent(UITransform).height = goalHeight;
    const list = v.list('Goals', totalHeight);
    miseEnPlace(app, level, config.recipesByDish.get(first?.targetId), 358 + goalHeight);
    goals.forEach((g, i) => {
        const row = app.kit.mount('OrderRow', list.content, 0, i * goalPitch);
        row.text('Name', app.objective(g));
        row.text('Count', '×' + g.count);
    });
    if (event) {
        const row = app.kit.mount('OrderRow', list.content, 0, goals.length * goalPitch);
        row.text('Name', '完成三同');
        row.text('Count', phrase('{0} 组', event.groups));
    }
    const stock = Array.from(config.tools.values()).filter(tool => level.toolStocks[tool.toolId] > 0)
        .map(tool => tool.name + ' ×' + level.toolStocks[tool.toolId]).join('、');
    v.text('Conditions/Rules', [
        tasting && tasting.originLabel + ' · ' + tasting.tastingNote,
        order?.request ?? level.orderText, order && level.orderText, order?.feature,
        '道具 · ' + (stock || '本桌未配备'),
        extra && (selected && !app.hidden(selected) ? '图鉴加做 · ' + selected.name : '含图鉴加做用料，可选做'),
        level.levelId === 'DARK_03' && '档案首次做出时冰封一份非订单料，两次有效取料后解冻。',
        journal && (progress.received(journal.id) ? '手记工艺图已领取' : '本桌首过获得一张寻艺工艺图'),
    ].filter(Boolean).join('\n'));
    v.text('Conditions/Limits', phrase('{0} 格　·　{1} 件　·　{2}　·　{3}',
        level.trayCapacity, level.boardItemCount + (extra?.ingredientIds.length ?? 0),
        level.moveLimit ? phrase('{0} 步', level.moveLimit) : '不限步',
        level.timeLimitSeconds ? phrase('{0} 秒', level.timeLimitSeconds) : '不限时'));
    fitBriefNotes(v);
    v.food('Order/Artwork', first ? config.itemArt(first.targetId) : 'homeSignature');
    v.button('Start', () => app.beginLevel(level.levelId));
}


function book(app: LabApp): void {
    const { config, progress } = app;
    const v = new View(app.kit, app.screen.at('SafeArea'));
    const folio = app.page.key?.startsWith('folio:') ? app.page.key.slice(6) : '';
    const revisit = app.page.key === 'revisit';
    const journalView = revisit || !!folio;
    const cuisines = config.orderedCuisines;
    const activeCuisine = folio || app.bookCuisine;
    const counted = activeCuisine && progress.cuisineCounts(activeCuisine);
    const reset = () => { app.bookScroll = 0; app.render(); };
    v.button('Help', () => journalView ? app.back() : openTutorial(app), journalView ? '返回' : '？');
    if (journalView) tutorialEntry(app, v.root, 253, 2);
    const sideCollection = app.bookCategory && !journalView ? app.bookCategory as 'PREP' | 'ODD' | 'DARK' : undefined;
    const found = sideCollection ? progress.collectionCount(sideCollection) : counted ? counted.found : progress.collectionCount('FORMAL');
    const total = sideCollection ? Array.from(config.items.values()).filter(item => item.collection === sideCollection).length :
        counted ? counted.total : config.menu.size;
    const rare = counted ? counted.rare + '/3' : progress.rareCount + '/' + config.journals.size;
    v.text('Collection/Count', phrase('已做 {0}/{1} · {2}', found, total,
        sideCollection ? collectionNames[sideCollection] : phrase('寻艺 {0}', rare) +
        (counted && counted.seal ? ' · 席印已得' : '')));
    v.bar('Collection/Progress', found / total);
    if (!sideCollection && counted && counted.seal)
        imageNode(v, 'Seal', config.artKey(config.cuisines.get(activeCuisine).sealArtId), 309, 89, 31, 31);

    const top = v.at('Recipes');
    const filters = instantiate(top);
    filters.name = 'CuisineTabs';
    v.root.addChild(filters);
    filters.setPosition(16, journalView ? -162 : -210);
    for (const node of [filters, filters.getChildByName('Viewport')]) node.getComponent(UITransform).height = 44;
    const scroll = filters.getComponent(ScrollView);
    scroll.horizontal = true;
    scroll.vertical = false;
    const darkBook = sideCollection === 'DARK';
    v.show('CuisineTabs', !folio && (!app.bookCategory || journalView || darkBook));
    if (darkBook) {
        tabstrip(app, v, 'CuisineTabs', darkTabNames, app.bookDarkTab, i => { app.bookDarkTab = i; app.bookScroll = 0; });
        darkNote(v, 'Collection/Count', app.bookDarkTab, 253);
    }
    if (!folio && (!app.bookCategory || journalView))
        tabstrip(app, v, 'CuisineTabs', ['八大菜系', ...cuisines.map(row => row.name)],
            cuisines.findIndex(row => row.id === activeCuisine) + 1, i => {
                app.bookCuisine = cuisines[i - 1]?.id ?? '';
                app.bookScroll = 0;
            });

    const extra = instantiate(v.at('All'));
    extra.name = 'Tier';
    v.root.addChild(extra);
    extra.setPosition(16, -261);
    const rareFilter = instantiate(v.at('All'));
    rareFilter.name = 'Rare';
    v.root.addChild(rareFilter);
    rareFilter.setPosition(104, -261);
    const special = instantiate(v.at('All'));
    special.name = 'Folio';
    v.root.addChild(special);
    special.setPosition(192, -261);
    const special2 = instantiate(v.at('All'));
    special2.name = 'Revisit';
    v.root.addChild(special2);
    special2.setPosition(278, -261);
    const tiers = ['', '日常家味', '地方招牌', '高端宴席'];
    v.button('Tier', () => { app.bookTier = tiers[(tiers.indexOf(app.bookTier) + 1) % tiers.length]; reset(); }, app.bookTier || '全部档次');
    v.button('Rare', () => { app.bookRare = !app.bookRare; reset(); }, app.bookRare ? '仅寻艺' : '含明单',
        app.bookRare ? palette.vermilion : palette.tan);
    v.button('Folio', !!counted && counted.folio ? () => app.go('UI18', 'folio:' + activeCuisine) : undefined, '手艺合页');
    v.button('Revisit', progress.revisit ? () => app.go('UI18', 'revisit') : undefined, '八地回访');
    const formalFilters = !journalView && !app.bookCategory;
    const expanded = formalFilters && app.bookFiltersOpen;
    for (const path of ['Tier', 'Rare', 'Folio', 'Revisit']) v.show(path, expanded);
    if (formalFilters) {
        const toggle = instantiate(v.at('All'));
        toggle.name = 'FiltersToggle';
        v.root.addChild(toggle);
        toggle.setPosition(290, -111);
        toggle.getComponent(UITransform).setContentSize(69, 42);
        toggle.getChildByName('Caption').getComponent(UITransform).setContentSize(65, 42);
        const count = Number(!!app.bookTier) + Number(app.bookRare);
        v.button('FiltersToggle', () => { app.bookFiltersOpen = !expanded; app.render(); },
            expanded ? '收起' : count ? '筛选 · ' + count : '筛选', expanded || count ? palette.vermilion : palette.tan);
    } else {
        v.at('Search').getComponent(UITransform).width = 343;
        for (const child of v.at('Search').children) child.getComponent(UITransform).width = 321;
    }
    top.setPosition(16, darkBook ? -298 : formalFilters ? (expanded ? -313 : -261) : (journalView && folio ? -163 : -212));
    v.at('Empty').setPosition(16, top.position.y - 5);
    const { top: safeTop, bottom: safeBottom } = platform.insets();
    fitFrontPage(app, safeTop, safeBottom);

    v.search(app.bookSearch, (query) => { app.bookSearch = query; reset(); });
    for (const [path, id, caption] of [
        ['All', '', '正式册'], ['Normal', 'PREP', '备料'], ['Odd', 'ODD', '趣作'], ['Dark', 'DARK', '风味挑战'],
    ] as const) {
        v.show(path, !journalView);
        v.button(path, () => { app.bookCategory = id; reset(); }, caption,
            app.bookCategory === id ? palette.vermilion : palette.tan);
    }
    const formal = journalView || !app.bookCategory;
    const rows = formal ? Array.from(config.menu.values()).filter(card =>
        (!activeCuisine || card.cuisineId === activeCuisine) &&
        (journalView ? card.discovery === '寻艺' : (!app.bookTier || card.tier === app.bookTier) &&
            (!app.bookRare || card.discovery === '寻艺'))).map(card => config.recipesByDish.get(card.dishId)) :
        Array.from(config.recipes.values()).filter(recipe => config.item(recipe.outputDishId).collection === app.bookCategory &&
            (!darkBook || !app.bookDarkTab || recipe.darkGroup === darkGroups[app.bookDarkTab - 1]));
    const filtered = rows.filter(recipe => !app.bookSearch || (!app.hidden(recipe) && matchesDish(recipe.name, app.bookSearch)))
        .map(recipe => ({ recipe, known: progress.discoveredDish(recipe.outputDishId) }))
        .sort((a, b) => darkBook && darkGroups[app.bookDarkTab - 1] === '南北差异' ?
            pairOrder(app, a.recipe) - pairOrder(app, b.recipe) : Number(b.known) - Number(a.known));
    v.show('Empty', !filtered.length);
    if (!filtered.length) {
        v.show('Empty', false);
        const scroll = v.list('Recipes', 0);
        const panel = app.kit.mount('SlotRow', scroll.content, 0, 0);
        panel.root.name = 'EmptyResult';
        const clearSearch = !!app.bookSearch;
        panel.text('Title', clearSearch ? t('没有找到「{0}」').replace('{0}', () => app.bookSearch) : '当前筛选下没有料理');
        panel.text('Body', clearSearch ? '可以缩短菜名，或清除搜索，查看这一栏的料理。' : '可以清除筛选，回到正式册查看全部菜系。');
        const button = app.kit.mount('FilterTab', panel.root);
        button.button('', () => {
            app.bookSearch = '';
            if (!clearSearch) {
                app.bookCategory = ''; app.bookTier = ''; app.bookRare = false; app.bookCuisine = '';
                if (journalView) { app.replace('UI18'); return; }
            }
            reset();
        }, clearSearch ? '清除搜索' : '查看全部料理', palette.vermilion);
        imageNode(panel, 'EmptyBowl', 'unknown', 0, 0, 1, 1);
        const layout = () => {
            const h = Math.max(260, top.getComponent(UITransform).height - 4);
            panel.root.getComponent(UITransform).height = h;
            place(panel.at('EmptyBowl'), 12, 10, 319, h - 172);
            panel.containedImage('EmptyBowl', 'unknown', 'unknown');
            place(panel.at('Title'), 16, h - 151, 311, 32);
            place(panel.at('Body'), 16, h - 115, 311, 52);
            place(button.root, 12, h - 56, 319, 44);
            place(button.at('Caption'), 2, 0, 315, 44);
            v.list('Recipes', h);
        };
        layout();
        top.on(Node.EventType.SIZE_CHANGED, layout);
        return;
    }
    const wide = filtered.length <= 4, columns = wide ? 1 : 2;
    const cardPitch = 190;
    const renderCard = (i: number, parent: Node) => {
        const { recipe, known } = filtered[i];
        const id = recipe.outputDishId, menu = config.menu.get(id), journal = config.journalsByDish.get(id);
        const hidden = app.hidden(recipe);
        const card = app.kit.mount('RecipeCard', parent, (i % columns) * 175, Math.floor(i / columns) * cardPitch);
        const received = journal && progress.received(journal.id);
        const art = journalView && received ? config.artKey(journal.craftArtId) :
            known ? config.itemArt(id) : hidden ? app.unknownArt(id) : config.itemArt(id);
        const photo = () => {
            if (hidden || (journalView && received)) card.containedImage('Artwork', art, 'unknown');
            else card.food('Artwork', art, config.item(id).iconKey);
        };
        if (!wide) photo();
        card.text('Name', hidden ? (journal ? '寻艺盖碗' : '待发现料理') : recipe.name);
        const status = known ? '已做' : '未做';
        card.text('Category', journal ? status + ' · ' + (received ? '已领图' : '未领图') :
            (menu?.tier ?? recipe.darkGroup ?? collectionNames[config.item(id).collection]) + ' · ' + status);
        const category = card.at('Category');
        category.getComponent(UITransform).width = journal ? 106 : 125;
        if (known) category.getComponent(Label).color = new Color().fromHEX(palette.cinnabar);
        const badges: [string, string, number][] = [];
        if (menu && !hidden) badges.push(['TierArt', config.artKey(menu.tierArtId), 142]);
        if (journal) badges.push(['Emblem', config.artKey(journal.emblemArtId), 121]);
        if (!wide) for (const [name, key, x] of badges) imageNode(card, name, key, x, 131, 21, 21);
        if (known) card.tint('Mat', palette.gold);
        const seeDetails = () => app.go(known ? 'UI19' : 'UI20', recipe.recipeId);
        const level = config.challengeByDish.get(id);
        if (level) {
            const challenge = () => app.challengeFromBook(id);
            card.root.getComponent(UITransform).height = 182;
            app.kit.tap(card.at('Artwork'), challenge);
            app.kit.tap(card.at('Name'), challenge);
            for (const [name, x, width, caption, action, tone] of [
                ['Challenge', 4, 105, challengeCaption(level), challenge, palette.vermilion],
                ['Details', 114, 50, '详情', seeDetails, palette.tan],
            ] as const) {
                const button = app.kit.mount('FilterTab', card.root, x, 155);
                button.root.name = name;
                button.root.getComponent(UITransform).setContentSize(width, 27);
                button.at('Caption').getComponent(UITransform).setContentSize(width - 4, 27);
                button.button('', action, caption, tone);
            }
        } else app.kit.tap(card.root, seeDetails);
        if (wide) {
            const note = hidden ? journal?.riddle ?? recipe.hiddenHint : menu?.caption ?? recipe.tastingNote ?? trialCaptions[id] ??
                ingredients(config, recipe).lines.filter(line => !line.depth).map(line => line.text).join('、');
            const body = caption(card, 'Category', 'Notes', note ?? '');
            const layout = () => {
                const pitch = Math.max(220, Math.floor(top.getComponent(UITransform).height / filtered.length));
                const h = pitch - 7, single = filtered.length === 1;
                card.root.setPosition(0, -i * pitch);
                card.root.getComponent(UITransform).setContentSize(343, h);
                const artH = single ? h - 155 : h - 60;
                for (const path of ['Artwork', 'Mat']) place(card.at(path), 5, 5, single ? 333 : 154, artH);
                const x = single ? 12 : 170, w = 331 - x, y = single ? artH + 10 : 12;
                place(card.at('Name'), x, y, w, 28);
                place(category, x, y + 29, w - 26, 22);
                place(body, x, y + 54, w, single ? 41 : Math.max(40, artH - 64));
                for (const [name, key] of badges) {
                    const bx = name === 'Emblem' ? 312 : 287;
                    const badge = card.root.getChildByName(name);
                    if (badge) {
                        place(badge, bx, y + 29, 19, 19);
                        card.containedImage(name, key, '');
                    } else imageNode(card, name, key, bx, y + 29, 19, 19);
                }
                if (level) for (const [name, bx, bw] of [['Challenge', 5, 218], ['Details', 230, 108]] as const) {
                    place(card.at(name), bx, h - 47, bw, 42);
                    place(card.at(name + '/Caption'), 2, 0, bw - 4, 42);
                }
                photo();
                v.list('Recipes', filtered.length * pitch);
            };
            layout();
            top.on(Node.EventType.SIZE_CHANGED, layout);
        }
        if (app.settings.highContrast) app.kit.contrast(card.root);
        return card.root;
    };
    if (wide) {
        const scroll = v.list('Recipes', 0);
        filtered.forEach((_, i) => renderCard(i, scroll.content));
        scroll.scrollToOffset(new Vec2(0, Math.min(app.bookScroll, scroll.getMaxScrollOffset().y)), 0);
        scroll.node.on('scrolling', () => { app.bookScroll = scroll.getScrollOffset().y; });
    } else v.virtual('Recipes', filtered.length, columns, cardPitch, app.bookScroll, renderCard, y => { app.bookScroll = y; });
}

function challengeCaption(level: Level): string {
    if (level.mode === 'MAIN') return phrase('挑战正篇第 {0} 关', level.position);
    return level.mode === 'LOCAL' ? '前往风味寻访' : '开始风味挑战';
}

interface BookRow {
    title: string; body?: string; art?: string; thumbnail?: string;
    samples?: { art: string; text: string }[]; action?: () => void;
}
function writeRows(app: LabApp, path: string, rows: BookRow[]): number {
    const list = app.screen.list(path, 0);
    let y = 0;
    for (const row of rows) {
        const card = app.kit.mount('SlotRow', list.content, 0, y);
        card.text('Title', row.title);
        const title = card.at('Title').getComponent(Label);
        title.overflow = Label.Overflow.SHRINK;
        const body = card.at('Body'), bounds = body.getComponent(UITransform), label = body.getComponent(Label);
        if (row.thumbnail) {
            const heading = card.at('Title');
            place(heading, 80, -heading.position.y, 251, heading.getComponent(UITransform).height);
            place(body, 80, -body.position.y, 251, bounds.height);
        }
        const text = row.body ?? '';
        body.active = !!text;
        if (text) {
            card.text('Body', text);
            label.overflow = Label.Overflow.RESIZE_HEIGHT;
            label.updateRenderData(true);
        }
        const size = card.root.getComponent(UITransform);
        size.height = Math.max(row.thumbnail ? 66 : 42, text ? -body.position.y + bounds.height + 8 : 0);
        if (row.thumbnail) imageNode(card, 'Thumbnail', row.thumbnail, 5, 4, 65, size.height - 8);
        if (row.samples?.length) {
            const w = (size.width - 12) / row.samples.length;
            const captionHeight = language === 'en' ? 45 : 28;
            row.samples.forEach((sample, i) => {
                const x = 6 + i * w;
                imageNode(card, 'Ingredient' + i, sample.art, x, size.height, w - 3, 67);
                const name = caption(card, 'Body', 'Name' + i, sample.text);
                name.active = true;
                name.getComponent(Label).horizontalAlign = Label.HorizontalAlign.CENTER;
                place(name, x, size.height + 70, w - 3, captionHeight);
            });
            size.height += 73 + captionHeight;
        }
        if (row.art) {
            imageNode(card, 'Reference', row.art, 24, size.height, 293, 146);
            size.height += 152;
        }
        y += size.height + 7;
        if (row.action) app.kit.tap(card.root, row.action);
    }
    app.screen.list(path, y);
    return Math.max(0, y - 7);
}

function detail(app: LabApp, recipe: Recipe): void {
    const { screen: v, config, progress } = app;
    const dish = config.item(recipe.outputDishId), card = config.menu.get(dish.id);
    const journal = config.journalsByDish.get(dish.id), known = progress.discoveredDish(dish.id), hidden = app.hidden(recipe);
    const received = journal && progress.received(journal.id);
    const hint = journal ? progress.hint(journal.id) : 0;
    v.text('Category', card ? config.cuisines.get(card.cuisineId).name + (hidden ? ' · 寻艺' : ' · ' + card.tier) :
        recipe.darkGroup ? recipe.darkGroup + ' · ' + recipe.originLabel : collectionNames[dish.collection]);
    v.text('Name', hidden ? (journal ? '寻艺盖碗' : '待发现料理') : dish.name);
    v.text('Description', journal ? (known ? '已发现' : '未发现') + ' · ' + (received ? '已领图' : '未领图') :
        card?.tableScene ?? (known ? '已亲手制成' : '首次确认后收录'));
    if (journal) imageNode(v, 'JournalEmblem', config.artKey(journal.emblemArtId), 305, 314, 33, 33);
    const rows: BookRow[] = [];
    if (recipe.darkGroup) rows.push({ title: recipe.darkGroup === '地方风味' || recipe.darkGroup === '南北差异' ? '当地怎样吃' : '试作笔记', body: recipe.tastingNote });
    if (recipe.partnerDishId) {
        const partner = config.recipesByDish.get(recipe.partnerDishId);
        rows.push({ title: '对照吃法 · ' + partner.name + '  ›', body: partner.originLabel + ' · ' + partner.tastingNote,
            action: () => app.replace(progress.discoveredDish(partner.outputDishId) ? 'UI19' : 'UI20', partner.recipeId) });
    }
    if (journal) {
        if (hidden) {
            rows.push({ title: '寻艺谜面', body: journal.riddle, art: config.artKey(journal.pageArtId) });
            rows.push(hint >= 1 ? { title: '补充线索', body: journal.clue } :
                { title: '再给一点线索  ›', body: '展开线索', action: () => app.reveal(journal.id, 1) });
            rows.push(hint >= 2 ? { title: '完整备料', body: journal.reveal } :
                { title: '看完整备料  ›', body: '可随时展开', action: () => app.reveal(journal.id, 2) });
        }
        const source = config.levelIndex.get(journal.rewardLevelId);
        rows.push({ title: received ? '已领工艺特写' : '工艺特写未领取',
            body: phrase('首过「{0}」领取。{1}', source.name,
                !received && known ? (card?.feature ?? '') : ''),
            art: received ? config.artKey(journal.craftArtId) : undefined,
            action: progress.isUnlocked(source.levelId) ? () => app.go('UI05', source.levelId) : undefined });
    }
    if (!hidden || hint >= 2) {
        const materials = ingredients(config, recipe);
        for (const line of materials.lines) rows.push({ title: (line.depth ? '前置 · ' : '') + line.text,
            thumbnail: line.itemId ? config.itemArt(line.itemId) : undefined,
            body: line.alternatives ? '可替代 · ' + line.alternatives : undefined });
    } else if (!journal) rows.push({ title: '实验线索', body: recipe.hiddenHint ?? '尝试组合不同的食材。' });
    if (card && !hidden) {
        if (language === 'en') {
            // 许多原始题签与特色说明相同，英文详情只展示一次。
            rows.push({ title: card.setting, body: card.feature });
            rows.push({ title: '配方', body: card.description + '\n' + card.comparison });
        } else {
            rows.push({ title: card.setting, body: card.localVersion + '\n' + card.tableScene });
            rows.push({ title: card.caption, body: card.feature + '\n' + card.description + '\n' + card.comparison });
        }
        for (const id of card.sourceIds) {
            const source = cultureSources.get(id);
            if (source) rows.push({ title: platform.canOpenSource ? '代表资料  ›' : '代表资料',
                body: source.title,
                action: platform.canOpenSource ? () => platform.openSource(source.uri) : undefined });
        }
        const related = config.recipesByDish.get(card.relatedDishId);
        if (related) rows.push({ title: '看相似菜  ›', body: app.hidden(related) ? '关联菜 · 寻艺盖碗' : related.name,
            action: () => app.go(progress.discovered(related.recipeId) ? 'UI19' : 'UI20', related.recipeId) });
    } else if (!hidden && dish.collection === 'PREP') {
        rows.push({ title: '备料如何使用', body: phrase('备齐上列用料后，在候选中确认制作。做好的{0}留在收集槽，占用一格，可继续合成。', dish.name) });
    } else if (!hidden && !recipe.darkGroup && (known || trialCaptions[dish.id]) && dish.visualBrief)
        rows.push({ title: '料理观察', body: trialCaptions[dish.id] ?? dish.visualBrief });
    const used = writeRows(app, 'Slots', rows);
    const slots = v.at('Slots').getComponent(UITransform);
    const extra = Math.max(0, slots.height - used - 4);
    if (extra) {
        for (const name of ['Category', 'Name', 'Description', 'JournalEmblem', 'Slots']) {
            const node = v.root.getChildByName(name);
            if (node) node.setPosition(node.position.x, node.position.y - extra);
        }
        for (const path of ['Hero', 'Hero/Artwork']) v.at(path).getComponent(UITransform).height += extra;
        slots.height -= extra;
        v.at('Slots/Viewport').getComponent(UITransform).height = slots.height;
        v.list('Slots', used);
    }
    if (hidden) v.containedImage('Hero/Artwork', app.unknownArt(dish.id), 'unknown');
    else v.food('Hero/Artwork', config.itemArt(dish.id), dish.iconKey);
    const level = config.challengeByDish.get(dish.id);
    v.button('Enter', level ? () => app.challengeFromBook(dish.id) : undefined,
        level ? challengeCaption(level) : '暂无对应关卡');
}

function result(app: LabApp): void {
    const { screen: v, config, progress } = app;
    const { game: g, victory, discoveryCount } = app.page.result;
    const level = g.level, stars = progress.stars(g), route = config.routes.get(level.routeId);
    const title = route ? phrase('{0} · 第 {1} 桌', route.name, level.position) : level.name;
    v.text('Report/Stars', '★'.repeat(stars) + '☆'.repeat(3 - stars));
    v.text('Report/Score', phrase('{0} 分 · 用步 {1} · 峰值 {2}',
        g.data.score, g.data.moves - g.data.extraMoves, g.data.peak));
    v.text('Report/Level', title);
    const last = config.recipes.get(g.data.discoveries[g.data.discoveries.length - 1]);
    const served = last?.outputDishId ?? g.objectives.find(goal => goal.type.startsWith('CRAFT'))?.targetId;
    const final = level.mode === 'MAIN' && progress.mainComplete && victory?.firstWin;
    const journal = config.journalsByLevel.get(level.levelId);
    const featured = Array.from(config.routes.values()).filter(row => row.featureLevelId === level.levelId);
    const rows: BookRow[] = g.objectives.map(goal => ({
        title: app.objective(goal) + ' · ' + Math.min(goal.count, g.data.progress[goal.objectiveId]) + '/' + goal.count,
        body: config.menu.get(goal.targetId)?.caption,
        thumbnail: !final && goal.type.startsWith('CRAFT') ? config.itemArt(goal.targetId) : undefined,
        art: final && goal.type === 'CRAFT_DISH' ? config.itemArt(goal.targetId) : undefined,
    }));
    if (g.eventGoal) rows.push({ title: '完成三同 · ' + Math.min(g.data.matchCount, g.eventGoal.groups) + '/' + phrase('{0} 组', g.eventGoal.groups) });
    for (const row of featured) rows.unshift({ title: row.name,
        body: '查看地方路线 · 四桌任选', action: () => app.openRouteFromResult(row.id) });
    if (journal && progress.received(journal.id)) rows.unshift({ title: victory?.journals.includes(journal.id) ?
        '本桌首过 · 已领取工艺图' : '查看已领工艺图', body: '寻艺手记  ›',
        action: () => app.go(progress.discoveredDish(journal.dishId) ? 'UI19' : 'UI20', journal.recipeId) });
    if (final) rows.unshift({ title: '正篇完成 · 八系发现', body: config.orderedCuisines.map(cuisine =>
        t(cuisine.name) + ' ' + progress.cuisineCounts(cuisine.id).found + '/20').join('  ') });
    const used = writeRows(app, 'Goals', rows);
    // Give a short report's spare height to the plated photograph above it.
    const list = v.at('Goals'), viewport = list.getComponent(UITransform);
    const gain = Math.max(0, viewport.height - used - 5);
    if (gain > 0) {
        for (const node of v.at('Report').children) {
            if (node.name !== 'Artwork') node.setPosition(node.position.x, node.position.y - gain);
        }
        v.at('Report').getComponent(UITransform).height += gain;
        v.at('Report/Artwork').getComponent(UITransform).height += gain;
        list.setPosition(list.position.x, list.position.y - gain);
        viewport.height -= gain;
        v.at('Goals/Viewport').getComponent(UITransform).height = viewport.height;
        v.list('Goals', used);
    }
    v.food('Report/Artwork', served ? config.itemArt(served) : 'homeSignature');
    v.text('Discoveries', phrase('本局新增 {0}', discoveryCount) + ' · ' + (final ?
        phrase('全册寻艺 {0}', progress.rareCount) + '/' + config.journals.size : '食单已完成'));
    const next = level.mode === 'MAIN' && !progress.mainComplete ? progress.current : undefined;
    const unknown = Array.from(config.journals.values()).find(row =>
        !progress.discoveredDish(row.dishId) && config.challengeByDish.has(row.dishId));
    const fromBook = app.levelOpenedFromBook;
    v.button('Next', next ? () => app.replace('UI05', next.levelId) : final ?
        (unknown ? () => app.go('UI20', unknown.recipeId) : () => app.leave()) : () => app.leave(),
        next ? '下一关 · ' + next.name : final && unknown ? '挑战寻艺' : fromBook ? '返回图鉴' :
            final ? '返回食单' : level.mode === 'LOCAL' ? '返回路线 · 四桌任选' : '返回挑战');
    v.show('Levels', !fromBook || !!next || (final && !!unknown));
    v.button('Levels', fromBook ? () => app.leave() : final ?
        () => app.go('UI18', progress.revisit ? 'revisit' : undefined) :
        featured.length ? () => app.openRouteFromResult(featured[0].id) : () => app.leave(),
        fromBook ? '返回图鉴' : final ? '看手艺' : featured.length ? '查看地方路线' : '返回食单');
    v.button('Replay', () => app.restart(), final ? '再摆一桌' : '重打本桌');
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
            app.settings[id] ? palette.vermilion : palette.tan,
        );
    v.show('Preferences/HapticsNote', !app.canVibrate);
    const node = v.at('Preferences/Volume'),
        slider = node.getComponent(Slider);
    slider.progress = app.settings.masterVolume;
    node.on('slide', () => app.previewVolume(slider.progress));
    const save = () => app.changeSetting('masterVolume', slider.progress);
    node.on(Node.EventType.TOUCH_END, save);
    slider.handle.node.on(Node.EventType.TOUCH_END, save);
    v.button('HelpLink', () => openTutorial(app));
    v.button('About', () => app.go('UI28'));
    ['HelpLink', 'About'].forEach((path, i) => {
        place(v.at(path), 16 + 175 * i, 561, 168, 48);
        place(v.at(path + '/Caption'), 3, 0, 162, 48);
    });
    imageNode(v, 'KitchenStillLife', 'homeSignature', 16, 696, 343, 95, true);
    const heading = caption(v, 'Preferences/musicOnTitle', 'Language', '语言');
    place(heading, 16, 611, 343, 32);
    languages.forEach((id, i) => {
        const button = app.kit.mount('LabButton', v.root, 16 + i * 117, 643);
        button.root.name = 'Language-' + id;
        button.root.getComponent(UITransform).setContentSize(109, 48);
        button.at('Caption').getComponent(UITransform).setContentSize(103, 48);
        button.button('', () => app.changeLanguage(id), undefined, language === id ? palette.vermilion : palette.tan);
        // 各语言使用自己的名称，便于在陌生语言界面中切换回来。
        button.at('Caption').getComponent(Label).string = languageName(id);
    });
}
function tableOrder(app: LabApp): void {
    const { screen: v, session: g, config } = app;
    const { level, data } = g;
    v.text('Title', '本桌食单');
    const rows: BookRow[] = [{ title: level.name, body: level.orderText }];
    const preparations: BookRow[] = [];
    let cover = '';
    for (const goal of g.objectives) {
        const recipe = config.recipesByDish.get(goal.targetId);
        const hidden = recipe && app.hidden(recipe);
        const menu = config.menu.get(goal.targetId);
        const art = recipe && !hidden ? config.itemArt(goal.targetId) : '';
        const count = Math.min(data.progress[goal.objectiveId], goal.count) + '/' + goal.count;
        const journal = config.journalsByDish.get(goal.targetId);
        rows.push({ title: (hidden ? phrase('制作一份{0}', journal ? '寻艺料理' : '待发现料理') : app.objective(goal)) + ' · ' + count,
            thumbnail: g.objectives.length > 1 ? art : undefined,
            body: hidden ? journal?.riddle ?? recipe.hiddenHint ?? '从候选料理查看线索。' :
                menu ? menu.request + '\n' + menu.feature : goal.description });
        if (!recipe || hidden) continue;
        cover ||= art;
        const slots = config.slots.get(recipe.recipeId);
        const shared = slots[0].forbiddenStates.filter(id => slots.every(slot => slot.forbiddenStates.includes(id)));
        const title = recipe.name + ' · 备料';
        if (slots.length <= 4 && slots.every(slot => slot.selectorType === 'ID' && !slot.alternativeIds.length)) {
            preparations.push({ title, body: shared.length ? phrase('{0}的食材不能入菜。',
                shared.map(id => config.states.get(id).name).join('、')) : '',
                samples: slots.map(slot => ({
                    art: config.itemArt(slot.selector),
                    text: [config.item(slot.selector).name + ' ×' + slot.count,
                        ...slot.requiredStates.map(id => phrase('需{0}', config.states.get(id).name)),
                        ...slot.forbiddenStates.filter(id => !shared.includes(id)).map(id => phrase('禁{0}', config.states.get(id).name))].join(' · '),
                })) });
        } else {
            const lines = ingredients(config, recipe).lines.filter(line => !line.depth);
            preparations.push({ title, body: lines.map(line => line.text +
                (line.alternatives ? (language === 'en' ? ' ' : '') + phrase('（可选：{0}）', line.alternatives) : '')).join('\n') });
        }
    }
    if (g.eventGoal) rows.push({ title: '完成三同 · ' + Math.min(data.matchCount, g.eventGoal.groups) + '/' + phrase('{0} 组', g.eventGoal.groups) });
    rows.push(...preparations, { title: '当前灶台', body: [phrase('案上可取 {0} 件', g.selectable.length),
        phrase('空槽 {0} / {1} 格', data.capacity - data.tray.length, data.capacity),
        Number.isFinite(g.movesLeft) && phrase('剩余步数{0}', g.movesLeft),
        Number.isFinite(g.secondsLeft) && phrase('剩余 {0} 秒', Math.ceil(g.secondsLeft))].filter(Boolean).join('　·　') });
    const used = writeRows(app, 'Topics', rows);
    const list = v.at('Topics').getComponent(ScrollView);
    const spare = list.node.getComponent(UITransform).height - used;
    if (spare >= 80) {
        for (const row of list.content.children) row.setPosition(row.position.x, row.position.y - spare);
        imageNode(new View(app.kit, list.content), 'OrderCover', cover || 'spiceCounter', 0, 0, 343, spare - 7, true);
        v.list('Topics', used + spare);
    }
    v.button('Return', () => app.back(), '返回灶台');
}

function aboutLab(app: LabApp): void {
    const { screen: v, config } = app;
    v.at('Lab').getComponent(UITransform).height += 43;
    v.at('Lab/Logo').getComponent(UITransform).height += 43;
    for (const path of ['Lab/Name', 'Lab/Version', 'HelpLink', 'Materials', 'Privacy']) {
        const node = v.at(path);
        node.setPosition(node.position.x, node.position.y - 43);
    }
    v.food('Lab/Logo', 'homeSignature');
    v.text('Lab/Version', phrase('游戏 1.1 · 配置 {0}', config.contentFingerprint));
    v.button('HelpLink', () => openTutorial(app));
    for (const [path, key] of [['Materials', 'materials'], ['Privacy', 'privacy']]) {
        const active = app.page.key === key;
        v.button(path, () => app.replace('UI28', active ? undefined : key), undefined, active ? palette.honey : palette.tan);
    }
    v.show('Details', false);
    const card = app.kit.mount('SlotRow', v.root, 16, 661);
    card.root.getComponent(UITransform).height = 130;
    place(card.at('Title'), 12, 9, 319, 30);
    place(card.at('Body'), 12, 43, 319, 75);
    const entry = app.page.key === 'privacy' ? ['本地数据说明', '通关成绩、已做料理和设置保存在当前设备。回到首页，可以从「继续未完成的食单」接着上次的进度。'] :
        app.page.key === 'materials' ? ['素材与鸣谢', '食材与成品特写用于辨认备料和出菜。正式菜谱详情中的「代表资料」列出了对应菜品的参考来源。音乐与操作音效由项目内合成。'] :
        ['开席食单', phrase('{0} 大菜系　·　{1} 道正式菜\n正篇与风味寻访可以任选。要找某道菜，可以从图鉴进入对应食单。',
            config.orderedCuisines.length, config.menu.size)];
    card.text('Title', entry[0]);
    card.text('Body', entry[1]);
}

function recoveryLayout(app: LabApp): void {
    const v = new View(app.kit, app.screen.at('Problem'));
    place(v.root, 16, 22, 343, 768);
    const hasHome = v.at('Home').active;
    const coverHeight = hasHome ? 316 : 376;
    // The loading prefab is already in the scene even when the resources bundle failed to load.
    const frame = app.loadingScreen.data.getChildByPath('Backdrop/Artwork').getComponent(Sprite).spriteFrame;
    const window = new Node('Kitchen');
    window.layer = v.root.layer;
    v.root.addChild(window);
    window.addComponent(UITransform).setAnchorPoint(0, 1);
    place(window, 4, 4, 335, coverHeight);
    window.addComponent(Mask);
    const art = instantiate(app.loadingScreen.data.getChildByPath('Backdrop/Artwork'));
    window.addChild(art);
    const scale = Math.max(335 / frame.originalSize.width, coverHeight / frame.originalSize.height);
    const w = frame.originalSize.width * scale, h = frame.originalSize.height * scale;
    place(art, (335 - w) / 2, (coverHeight - h) / 2, w, h);
    place(v.at('Icon'), 12, coverHeight + 15, 319, 48);
    place(v.at('Title'), 12, coverHeight + 66, 319, 43);
    place(v.at('Message'), 20, coverHeight + 116, 303, 61);
    const note = app.progress?.damaged ?
        (app.progress.backup ? '可以恢复上一份可用存档。点击恢复后，还需再确认一次。' : '可以新建档案继续游戏。点击新建后，还需再确认一次。') :
        app.savePending ? '保留当前窗口，点击重试后会再次保存这次实验。' :
        app.progress?.readError ? '请先重试读取当前设备的存档。' :
        '准备好后点击重试，游戏会重新执行刚才的操作。';
    const hint = caption(v, 'Message', 'RecoveryHint', note);
    place(hint, 25, coverHeight + 188, 293, 73);
    place(v.at('Retry'), 16, hasHome ? 635 : 695, 311, 48);
    place(v.at('Home'), 16, 695, 311, 46);
}

function renderPracticePage(demo: LabApp): void {
    if (demo.page.id === 'UI02' || demo.page.id === 'UI18') {
        bindNavigation(demo);
        fitFrontPage(demo, 29, 18);
    }
    if (demo.page.id === 'UI07') renderGame(demo);
    else renderPage(demo);
}

function help(app: LabApp): void {
    if (app.page.key === 'order' && app.session?.level) {
        tutorialEntry(app, app.screen.root);
        return tableOrder(app);
    }
    renderCourse(app, renderPracticePage);
}
export function renderPage(app: LabApp): void {
    const v = app.screen,
        id = app.page.id;
    if (v.root.getChildByName('Back')) v.button('Back', () => app.back());
    if (v.root.getChildByName('Help')) v.button('Help', () => openTutorial(app), '？');
    if (['UI05', 'UI16', 'UI19', 'UI20', 'UI21', 'UI24'].includes(id)) tutorialEntry(app, v.root);
    switch (id) {
        case 'UI01':
            v.text('SafeArea/Loading/Percent', Math.round((app.loadedCount / (TABLES.length + 1)) * 100) + '%');
            v.bar('SafeArea/Loading/Progress', app.loadedCount / (TABLES.length + 1));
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
                level ? app.config.modes.get(level.mode).name + ' · ' + app.levelTitle(level) : '旧版实验',
            );
            const goal = level && app.config.objectives.get(level.levelId).find(row => row.type.startsWith('CRAFT'));
            imageNode(v, 'SavedDish', goal ? app.config.itemArt(goal.targetId) : 'homeSignature', 16, 92, 343, 276, true);
            if (app.restoredError) v.text('Record/Message', app.restoredError);
            else if (level) v.text('Record/Message', [app.config.routes.get(level.routeId)?.name, level.orderText].filter(Boolean).join(' · '));
            v.button('Record/Resume', s && !app.restoredError ? () => app.resumeSnapshot(s) : undefined);
            v.button('Record/Restart', () => app.confirm('放弃本局记录？', () => app.discardActive()), '放弃本局记录');
            v.button('Home', () => app.home());
            break;
        }
        case 'UI28':
            aboutLab(app);
            break;
        case 'UI29':
            v.text('Problem/Message', app.errorMessage);
            v.button('Problem/Retry', () => app.retry());
            v.show('Problem/Home', !!app.progress && (!app.progress.readError || app.progress.damaged) && !app.savePending);
            if (app.progress?.damaged) {
                const action = app.progress.backup ? '恢复上一份存档' : '新建档案';
                v.button('Problem/Home', () => {
                    if (!app.confirmRecovery) {
                        app.confirmRecovery = true;
                        app.errorMessage = phrase('将保留损坏记录。再次点击以确认{0}。', action);
                        app.render();
                        return;
                    }
                    try { app.progress.recover(platform.tutorialBuildId); void app.boot(); }
                    catch { app.errorMessage = '恢复未成功，请重试读取档案。'; app.render(); }
                }, app.confirmRecovery ? phrase('确认{0}', action) : action);
            } else v.button('Problem/Home', () => app.home());
            recoveryLayout(app);
            break;
    }
    drawFeedback(app);
}

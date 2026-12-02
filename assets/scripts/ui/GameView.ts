import { Color, EventTouch, Node, Sprite, UITransform, Vec2 } from 'cc';
import type { Item } from '../domain/Recipes';
import type { LabApp } from './LabApp';
import { drawFeedback } from './Presentation';
import { palette } from './Kit';
import { ingredients } from './Cookbook';

const states: Record<string, [string, string]> = {
    FROZEN: ['冰封', '#CDECF4'],
    CHILLED: ['冷却', '#DEEFF0'],
    MUTATED: ['变异', '#F0DDF4'],
    SPOILED: ['变质', '#FBDDC8'],
    COOKED: ['熟制', '#F9E8BE'],
    LOCKED: ['锁定', '#E9D9C2'],
    GUARD: ['保鲜', '#D9E8D1'],
};
export function tile(
    app: LabApp,
    parent: Node,
    item: Item,
    x: number,
    y: number,
    w: number,
    h: number,
    action: () => void,
    hold: () => void,
    options: { dim?: boolean; selected?: boolean; board?: boolean } = {},
): Node {
    const card = app.kit.mount('FoodTile', parent, x, y),
        ui = card.root.getComponent(UITransform);
    card.root.setScale(w / ui.width, h / ui.height, 1);
    const state = item.locked
        ? states.LOCKED
        : (states[item.stateIds.find((s) => !!states[s])] ?? (item.guard ? states.GUARD : undefined));
    card.root.name = (state ? 'UI12 ' + state[0] + ' ' : 'FoodTile ') + item.instanceId;
    card.tint('', options.selected ? palette.gold : options.dim ? '#CDBE9F' : (state?.[1] ?? palette.paper));
    const cfg = app.config.item(item.configId);
    card.image('Artwork', app.config.itemArt(cfg.id), cfg.iconKey);
    card.text('Name', cfg.name);
    if (state) {
        const badge = app.kit.mount('UI12', card.at('Status'));
        badge.text('State', state[0]);
        badge.tint('', app.settings.highContrast ? '#FFFFFF' : state[1]);
    }
    if (!options.board) app.kit.tap(card.root, action, hold);
    return card.root;
}
const ingredientCats = {
    VEGETABLE: '蔬菜',
    FRUIT: '水果',
    PROTEIN: '蛋白',
    STAPLE: '主食',
    DAIRY: '乳品',
    MEAT: '肉类',
    SEASONING: '调味',
    SPECIAL: '特殊',
    DRINK: '饮品',
    SEAFOOD: '海鲜',
    SWEETENER: '甜味',
};
export function renderGame(app: LabApp): void {
    const { screen: v, session: g, kit } = app;
    if (!g) return;
    const lab = !g.level,
        highlight = new Set<string>(),
        overlay = app.sheets[app.sheets.length - 1];
    if (overlay?.id === 'UI08' || overlay?.id === 'UI09') {
        const selected = overlay.id === 'UI09' ? overlay.key : app.candidate;
        g
            .candidates()
            .find((c) => c.id === selected)
            ?.instanceIds.forEach((id) => highlight.add(id));
    } else if (overlay?.id === 'UI26') {
        const station = g.rules.stationMechanisms.find((s) => s.mechanismId === overlay.key);
        for (const item of station ? g.rules.stationTargets(station) : g.toolTargets(overlay.key))
            highlight.add(item.instanceId);
    }
    v.button('Back', () => app.back());
    v.button('Menu', () => (lab ? app.go('UI22', app.labDish ? 'lab' : undefined) : app.open('UI15')));
    const route = app.config.routes.get(g.level?.routeId);
    const trial = app.config.recipesByDish.get(app.labDish);
    v.text('Title', lab ? '自由实验' : route ? '委托 · 第 ' + g.level.position + ' 桌' :
        g.level.mode === 'DARK' ? '黑暗挑战' : '第 ' + g.level.position + ' 关');
    v.text('Subtitle', lab ? trial ? (app.hidden(trial) ? '寻艺盖碗 · 点右上查看线索' : trial.name + ' · 点右上看备料') :
        '基础备料全年可取' : app.levelTitle(g.level));
    if (lab) labBoard(app);
    else levelBoard(app, highlight);
    const candidates = g.candidates(),
        pairs = g.pairs().filter(row => row.config.actionType !== 'HINT'),
        offer = candidates.length ? () => app.offer() : undefined;
    v.show('Offer', !pairs.length);
    v.show('OfferWithPair', !!pairs.length);
    v.show('Pair', !!pairs.length);
    const tone = candidates.length ? palette.celadon : palette.paper;
    v.button(
        'Offer',
        offer,
        candidates.length ? g.level?.levelId === 'LEVEL_001' && !g.data.discoveries.length ?
            '留青椒和肉片 · 确认做菜  ›' : '发现 ' + candidates.length + ' 个可合成配方  ›' : '暂无可合成配方',
        tone,
    );
    v.button('OfferWithPair', offer, candidates.length ? candidates.length + ' 个配方' : '暂无配方', tone);
    v.button(
        'Pair',
        () => {
            app.pair = pairs[0].id;
            app.open('UI11');
        },
        '食材交互 · ' + pairs.length,
    );
    v.text('Tray/Count', g.data.tray.length + ' / ' + g.data.capacity);
    const host = v.at('Tray/Slots'),
        cols = g.data.capacity > 7 ? 5 : g.data.capacity;
    const step = Math.min(64, host.getComponent(UITransform).width / cols);
    for (let i = 0; i < g.data.capacity; i++) {
        const x = (i % cols) * step,
            y = Math.floor(i / cols) * 48,
            item = g.data.tray[i];
        if (!item) {
            kit.mount('TraySlot', host, x, y);
            continue;
        }
        const detail = () => app.open('UI30', item.instanceId);
        const n = tile(app, host, item, x, y, 44, 44, detail, detail, {
            selected: highlight.has(item.instanceId),
        });
        if (app.animateItem === item.instanceId) {
            app.animateItem = '';
            kit.pop(n);
        }
    }
    if (lab) {
        v.button('Clear', () =>
            app.confirm('清空实验槽？', () => {
                g.clearLab();
                app.finishOperation();
            }),
        );
        v.button('Recipes', offer, undefined, candidates.length ? palette.plum : palette.tan);
    } else {
        for (const [path, id] of [
            ['Undo', 'TOOL_UNDO'],
            ['Remove', 'TOOL_REMOVE'],
            ['Shuffle', 'TOOL_SHUFFLE'],
            ['Expand', 'TOOL_EXPAND'],
        ]) {
            const reason = g.toolReason(id);
            v.button(
                path,
                reason ? undefined : () => pickTool(app, id),
                g.config.tools.get(id).name + ' ' + g.data.toolStocks[id],
                reason ? palette.tan : palette.celadon,
            );
        }
        v.button('More', () => app.open('UI13'));
    }
    drawFeedback(app);
}
function levelBoard(app: LabApp, highlight: Set<string>): void {
    const { screen: v, session: g, kit } = app;
    v.text(
        'Orders/Limits',
        [
            Number.isFinite(g.movesLeft) ? '剩余 ' + g.movesLeft + ' 步' : '不限步',
            Number.isFinite(g.secondsLeft) ? Math.ceil(g.secondsLeft) + ' 秒' : '不限时',
        ].join('  ·  '),
    );
    kit.tap(v.at('Orders/Heading'), () => app.go('UI22', 'order'));
    v.text('Orders/Heading', '食单  ›');
    const list = v.list('Orders/Goals', (g.objectives.length + Number(!!g.eventGoal)) * 24);
    g.objectives.forEach((goal, i) => {
        const row = kit.mount('GoalLine', list.content, 0, i * 24);
        row.text('Name', app.objective(goal));
        row.text('Count', Math.min(goal.count, g.data.progress[goal.objectiveId]) + '/' + goal.count);
    });
    if (g.eventGoal) {
        const row = kit.mount('GoalLine', list.content, 0, g.objectives.length * 24);
        row.text('Name', '完成三同');
        row.text('Count', g.data.matchCount + '/' + g.eventGoal.groups + ' 组');
    }
    const station = g.rules.stationMechanisms.find((s) => g.rules.stationTargets(s).length),
        section = g.mechanism('SECTION_GATE');
    v.show('BoardHint', !station && !section);
    if (g.level.requireBoardEmpty && g.mechanism('RECIPE_OFFER'))
        v.text('BoardHint', '交单时需清空棋盘，注意为配方留料。');
    v.show('Station', !!station);
    v.show('Section', !!section);
    if (station)
        v.button(
            'Station',
            () => {
                app.toolTarget = '';
                app.toolRevision = g.data.revision;
                app.open('UI26', station.mechanismId);
            },
            station.name,
        );
    if (section)
        v.button(
            'Section',
            () => app.operate(() => g.selectSection((g.data.section + 1) % section.params.sections)),
            '切换区域 ' + (g.data.section + 1),
        );
    v.text('Board/Remaining', '剩余 ' + g.remainingBoard.length + ' 件');
    const host = v.at('Board/Tiles'),
        box = host.getComponent(UITransform);
    const px = (item: Item) => item.x + item.layer * 0.28,
        py = (item: Item) => item.y - item.layer * 0.27;
    const xs = g.data.board.map(px),
        ys = g.data.board.map(py),
        left = Math.min(...xs),
        top = Math.min(...ys);
    const sx = Math.max(...xs) - left,
        sy = Math.max(...ys) - top;
    const size = Math.min(66, box.width / (sx + 1), box.height / (sy + 1));
    const dx = Math.min(size * 1.15, (box.width - size) / Math.max(1, sx)),
        dy = Math.min(size * 1.25, (box.height - size) / Math.max(1, sy));
    const surface: { node: Node; item: Item; choose: () => void }[] = [];
    for (const item of g.remainingBoard.sort((a, b) => a.layer - b.layer || a.y - b.y || a.x - b.x)) {
        const x = (box.width - size - sx * dx) / 2 + (px(item) - left) * dx;
        const y = (box.height - size - sy * dy) / 2 + (py(item) - top) * dy,
            disabled = !g.available(item);
        const choose = () => {
            if (g.data.tray.length >= g.data.capacity && g.candidates().length) {
                app.offer();
                return;
            }
            if (disabled) {
                app.notify(
                    g.blocked(item)
                        ? '食材被上层遮挡'
                        : item.locked
                          ? '食材已锁定'
                          : item.stateIds.includes('FROZEN')
                            ? '冰封食材需要解冻'
                            : '当前食材不可选',
                );
                return;
            }
            app.operate(() => g.click(item.instanceId));
        };
        const node = tile(app, host, item, x, y, size, size, choose, () => app.open('UI30', item.instanceId), {
            dim: disabled,
            selected: highlight.has(item.instanceId),
            board: true,
        });
        surface.push({ node, item, choose });
    }
    // The board owns the gesture. A drag remains captured when it crosses tile boundaries.
    let path: typeof surface = [],
        started = 0,
        revision = 0,
        moved = false,
        pointer = -1,
        invalid = false,
        hovered: Item | undefined;
    let origin = new Vec2();
    const hit = (e: EventTouch) => {
        const point = e.getLocation();
        for (let i = surface.length - 1; i >= 0; i--)
            if (surface[i].node.getComponent(UITransform).hitTest(point, e.windowId)) return surface[i];
        return undefined;
    };
    const colors = new Map<Node, Color>();
    const append = (e: EventTouch) => {
        const entry = hit(e);
        if (!entry || entry.item === hovered) return;
        hovered = entry.item;
        if (path.includes(entry) || path.length >= g.config.number('maxRecipeInputs') ||
            (path.length && !g.available(entry.item))) {
            invalid = true;
            return;
        }
        path.push(entry);
        const sprite = entry.node.getComponent(Sprite);
        colors.set(entry.node, sprite.color.clone());
        sprite.color = new Color().fromHEX(palette.gold);
    };
    const clear = () => {
        for (const [node, color] of colors) node.getComponent(Sprite).color = color;
        colors.clear();
        path = [];
        pointer = -1;
        hovered = undefined;
    };
    host.on(Node.EventType.TOUCH_START, (e: EventTouch) => {
        if (pointer !== -1) return;
        pointer = e.getID();
        origin = e.getUILocation();
        started = Date.now();
        revision = g.data.revision;
        moved = false;
        invalid = false;
        append(e);
    });
    host.on(Node.EventType.TOUCH_MOVE, (e: EventTouch) => {
        if (pointer !== e.getID()) return;
        if (Vec2.distance(origin, e.getUILocation()) > 14) {
            moved = true;
            append(e);
        }
    });
    host.on(Node.EventType.TOUCH_CANCEL, (e: EventTouch) => {
        if (pointer === e.getID()) clear();
    });
    host.on(Node.EventType.TOUCH_END, (e: EventTouch) => {
        if (pointer !== e.getID()) return;
        if (Vec2.distance(origin, e.getUILocation()) > 14) moved = true;
        if (moved) append(e);
        const chosen = path.slice();
        clear();
        if (!chosen.length) return;
        if (!moved) {
            if (Date.now() - started >= 430) app.open('UI30', chosen[0].item.instanceId);
            else chosen[0].choose();
            return;
        }
        if (!g.config.enabled('prepSwipeEnabled')) return;
        const ids = chosen.map((entry) => entry.item.instanceId);
        if (invalid || app.frozen || app.savePending || !g.collectStroke(ids, revision)) {
            app.notify('连划相邻的表层食材，凑成三同或一份可确认的配方');
            return;
        }
        app.finishOperation();
        if (
            g.open && !app.savePending &&
            !app.sheets.length &&
            g.candidates().some((row) => ids.every((id) => row.instanceIds.includes(id)))
        ) {
            app.offer(ids);
        }
    });
}
function labBoard(app: LabApp): void {
    const { screen: v, config, session: g, kit } = app;
    v.search(app.labSearch, (query) => {
        app.labSearch = query;
        app.labScroll = 0;
        app.render();
    });
    const recipe = config.recipesByDish.get(app.labDish);
    const journal = config.journalsByDish.get(app.labDish);
    app.labFocus = new Set(recipe && (!app.hidden(recipe) || (journal && app.progress.hint(journal.id) === 2)) ?
        ingredients(config, recipe).baseIds : []);
    const all = config.baseIngredients;
    const filters = ['', ...Array.from(new Set(all.map((i) => i.category)))],
        tabs = v.list('Filters', filters.length * 70, true);
    filters.forEach((cat, i) =>
        kit.mount('FilterTab', tabs.content, i * 70, 0).button(
            '',
            () => {
                app.labCategory = cat;
                app.labScroll = 0;
                app.render();
            },
            cat ? (ingredientCats[cat] ?? cat) : '全部',
            app.labCategory === cat ? palette.cinnabar : palette.tan,
        ),
    );
    const rows = all
        .filter(
            (i) =>
                (!app.labCategory || i.category === app.labCategory) &&
                (!app.labSearch || i.name.includes(app.labSearch)),
        )
        .sort((a, b) => Number(app.labFocus.has(b.id)) - Number(app.labFocus.has(a.id)));
    v.show('Empty', !rows.length);
    v.virtual(
        'Ingredients',
        rows.length,
        5,
        71,
        app.labScroll,
        (i, parent) => {
            const cfg = rows[i];
            const item: Item = {
                configId: cfg.id,
                instanceId: cfg.id,
                stateIds: [],
                sequence: 0,
                layer: 0,
                x: 0,
                y: 0,
                blockedBy: [],
                locked: false,
                protected: false,
                removed: false,
            };
            return tile(
                app,
                parent,
                item,
                (i % 5) * 69,
                Math.floor(i / 5) * 71,
                65,
                65,
                () => app.operate(() => g.addIngredient(cfg.id)),
                () => app.notify(cfg.inspectText ?? cfg.name, 3),
                { selected: app.labFocus.has(cfg.id) },
            );
        },
        (offset) => {
            app.labScroll = offset;
        },
    );
}
export function pickTool(app: LabApp, id: string): void {
    const g = app.session,
        reason = g.toolReason(id);
    if (reason) {
        app.notify(reason);
        return;
    }
    if (g.config.tools.get(id).targetMode === 'PLAYER_CHOSEN') {
        app.toolTarget = '';
        app.toolRevision = g.data.revision;
        app.open('UI26', id);
    } else app.operate(() => g.useTool(id));
}

import { Color, EventTouch, instantiate, Label, Node, Sprite, UITransform, Vec2 } from 'cc';
import type { Item } from '../domain/Recipes';
import type { LabApp } from './LabApp';
import { drawFeedback } from './Presentation';
import { palette } from './Kit';
import { servingTile } from './ServingTile';
import { servingLayout } from './ServingLayout';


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
    options: { selected?: boolean } = {},
): Node {
    const card = app.kit.mount('FoodTile', parent, x, y),
        ui = card.root.getComponent(UITransform);
    card.root.setScale(w / ui.width, h / ui.height, 1);
    const state = item.locked
        ? states.LOCKED
        : (states[item.stateIds.find((s) => !!states[s])] ?? (item.guard ? states.GUARD : undefined));
    card.root.name = (state ? 'UI12 ' + state[0] + ' ' : 'FoodTile ') + item.instanceId;
    card.tint('', options.selected ? palette.gold : (state?.[1] ?? palette.porcelain));
    const cfg = app.config.item(item.configId);
    card.food('Artwork', app.config.itemArt(cfg.id), cfg.iconKey);
    card.at('Artwork').getComponent(Sprite).color = Color.WHITE;
    card.text('Name', cfg.name);
    const name = card.at('Name');
    name.getComponent(Label).fontSize = 11;
    if (state) {
        const badge = app.kit.mount('UI12', card.at('Status'));
        badge.text('State', state[0]);
        badge.tint('', app.settings.highContrast ? '#FFFFFF' : state[1]);
    }
    app.kit.tap(card.root, action, hold);
    return card.root;
}
const traySlotSize = 44;
const trayRowPitch = 48;

export function renderGame(app: LabApp): void {
    const { screen: v, session: g, kit } = app;
    if (!g?.level) return;
    const highlight = new Set<string>(),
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
    v.button('Menu', () => app.open('UI15'));
    const route = app.config.routes.get(g.level.routeId);
    v.text('Title', route ? '委托 · 第 ' + g.level.position + ' 桌' :
        g.level.mode === 'DARK' ? '黑暗挑战' : '第 ' + g.level.position + ' 关');
    v.text('Subtitle', app.levelTitle(g.level));
    const host = v.at('Tray/Slots'), slotBox = host.getComponent(UITransform);
    const cols = g.data.capacity > 7 ? 5 : g.data.capacity;
    const rows = Math.ceil(g.data.capacity / cols);
    const slotHeight = traySlotSize + (rows - 1) * trayRowPitch;
    const reclaimed = slotBox.height - slotHeight;
    slotBox.height = slotHeight;
    v.at('Tray').getComponent(UITransform).height -= reclaimed;
    // Keep the tray bottom and tool buttons fixed; move the recipe buttons with the tray top.
    for (const path of ['Tray', 'Offer', 'OfferWithPair', 'Pair']) {
        const node = v.at(path);
        node.setPosition(node.position.x, node.position.y - reclaimed);
    }
    for (const path of ['Board', 'Board/Tiles']) v.at(path).getComponent(UITransform).height += reclaimed;
    dockRecipeControls(app);
    levelBoard(app, highlight);
    const candidates = g.candidates(),
        pairs = g.pairs().filter(row => row.config.actionType !== 'HINT'),
        offer = candidates.length ? () => app.offer() : undefined;
    v.show('Offer', !pairs.length);
    v.show('OfferWithPair', !!pairs.length);
    v.show('Pair', !!pairs.length);
    const tone = candidates.length ? palette.cinnabar : palette.paper;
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
    const step = Math.min(64, slotBox.width / cols);
    for (let i = 0; i < g.data.capacity; i++) {
        const x = (slotBox.width - (cols - 1) * step - traySlotSize) / 2 + (i % cols) * step,
            y = Math.floor(i / cols) * trayRowPitch,
            item = g.data.tray[i];
        if (!item) {
            kit.mount('TraySlot', host, x, y);
            continue;
        }
        const detail = () => app.open('UI30', item.instanceId);
        const n = tile(app, host, item, x, y, traySlotSize, traySlotSize, detail, detail, {
            selected: highlight.has(item.instanceId),
        });
        if (app.animateItem === item.instanceId) {
            kit.pop(n);
        }
    }
    app.animateItem = '';
    for (const [path, id] of [
        ['Undo', 'TOOL_UNDO'],
        ['Remove', 'TOOL_REMOVE'],
        ['Shuffle', 'TOOL_SHUFFLE'],
        ['Expand', 'TOOL_EXPAND'],
    ]) {
        const reason = g.toolReason(id);
        if (reason) v.at(path + '/Utensil').getComponent(Sprite).color = new Color(201, 191, 172, 215);
        v.button(
            path,
            reason ? undefined : () => pickTool(app, id),
            g.config.tools.get(id).name + ' ' + g.data.toolStocks[id],
            reason ? palette.tan : palette.honey,
        );
    }
    const equipped = Array.from(g.config.tools.values()).some(t => (g.level.toolStocks[t.toolId] ?? t.initialStock) > 0);
    for (const path of ['Undo', 'Remove', 'Shuffle', 'Expand', 'More']) v.show(path, equipped);
    v.button('More', () => app.open('UI13'));
    drawFeedback(app);
}
function dockRecipeControls(app: LabApp): void {
    const v = app.screen, tray = v.at('Tray'), slot = v.at('Tray/Slots');
    const headerHeight = 36;
    const shift = headerHeight - (-slot.position.y);
    tray.setPosition(tray.position.x, tray.position.y + shift);
    tray.getComponent(UITransform).height += shift;
    slot.setPosition(slot.position.x, -headerHeight);
    for (const [path, x, width] of [['Offer', 84, 211], ['OfferWithPair', 84, 103], ['Pair', 190, 105]] as const) {
        const node = v.at(path);
        node.setSiblingIndex(v.root.children.length - 1);
        node.setPosition(x, tray.position.y - 2);
        node.getComponent(UITransform).setContentSize(width, 32);
        const caption = node.getChildByName('Caption');
        caption.getComponent(UITransform).setContentSize(width - 6, 32);
        caption.getComponent(Label).overflow = Label.Overflow.SHRINK;
    }
    v.at('Tray/Heading').getComponent(UITransform).width = 60;
    const board = v.at('Board'), bounds = board.getComponent(UITransform);
    const extra = board.position.y - tray.position.y - 5 - bounds.height;
    bounds.height += extra;
    v.at('Board/Tiles').getComponent(UITransform).height += extra;
}

const cueCache = new WeakMap<LabApp['session'], { revision: number; hint: boolean; cues: Map<string, string> }>();

function boardCues(app: LabApp): Map<string, string> {
    const game = app.session, cues = new Map<string, string>();
    if (app.sheets.length || game.data.tray.length >= game.data.capacity) return cues;
    const previous = cueCache.get(game);
    if (previous?.revision === game.data.revision && previous.hint === app.hintActive) return previous.cues;
    const order = new Set(game.objectives.filter(o => o.type.startsWith('CRAFT') &&
        game.data.progress[o.objectiveId] < o.count).map(o => app.config.recipesByDish.get(o.targetId)?.recipeId));
    const choices = game.selectable;
    const hintTool = app.hintActive;
    for (const item of choices) {
        const tray = [...game.data.tray, item];
        if (game.recipes.triple(tray).includes(item)) cues.set(item.instanceId, '可三同');
        else if (game.recipes.scan(tray, game.data.revision).some(c => c.instanceIds.includes(item.instanceId) &&
            (hintTool || order.has(c.recipeId)))) cues.set(item.instanceId, '可配菜');
        if (cues.size === 2) break;
    }
    if (!cues.size) {
        const match = choices.find(item => game.recipes.legal(item) &&
            Array.from(order).some(id => app.config.slots.get(id)?.some(slot => game.recipes.accepts(slot, item))));
        if (match) cues.set(match.instanceId, '食单用料');
    }
    cueCache.set(game, { revision: game.data.revision, hint: app.hintActive, cues });
    return cues;
}

function showOrderIngredients(app: LabApp, top: number): number {
    const { config, screen, session } = app;
    const targets = new Set(session.objectives.filter(goal => goal.type.startsWith('CRAFT')).map(goal => goal.targetId));
    const extraDishId = session.data.cookbookDishId;
    if (extraDishId) targets.add(extraDishId);
    const lines: string[] = [];
    for (const id of targets) {
        const recipe = config.recipesByDish.get(id);
        if (!recipe) continue;
        const materials = config.slots.get(recipe.recipeId).map(slot => {
            const names = slot.selectorType === 'TAG' ? [config.tags.get(slot.selector).name] :
                [slot.selector, ...slot.alternativeIds].map(itemId => config.item(itemId).name);
            const states = slot.requiredStates.map(stateId => config.states.get(stateId).name);
            return names.join('或') + (states.length ? '（' + states.join('、') + '）' : '') + ' ×' + slot.count;
        });
        const dishName = id === extraDishId && app.hidden(recipe) ? '寻艺料理' : recipe.name;
        const title = targets.size === 1 ? '所需食材' : dishName + '用料';
        lines.push(title + '　' + materials.join('、'));
    }
    if (!lines.length) return 0;
    const node = instantiate(screen.at('Orders/Limits'));
    node.name = 'Ingredients';
    screen.at('Orders').addChild(node);
    const goals = screen.at('Orders/Goals');
    node.setPosition(goals.position.x, -top);
    const box = node.getComponent(UITransform);
    box.width = goals.getComponent(UITransform).width;
    const label = node.getComponent(Label);
    label.horizontalAlign = Label.HorizontalAlign.LEFT;
    label.overflow = Label.Overflow.RESIZE_HEIGHT;
    label.lineHeight = 17;
    label.string = lines.join('\n');
    label.updateRenderData(true);
    return Math.ceil(box.height) + 4;
}

export function updateOrderLimits(app: LabApp): void {
    const { screen: v, session: g } = app;
    v.text(
        'Orders/Limits',
        [
            Number.isFinite(g.movesLeft) ? '剩余 ' + g.movesLeft + ' 步' : '不限步',
            Number.isFinite(g.secondsLeft) ? Math.ceil(g.secondsLeft) + ' 秒' : '不限时',
        ].join('  ·  '),
    );
}

function levelBoard(app: LabApp, highlight: Set<string>): void {
    const { screen: v, session: g, kit } = app;
    updateOrderLimits(app);
    kit.tap(v.at('Orders'), () => app.go('UI22', 'order'));
    v.text('Orders/Heading', '食单  ›');
    const goals = g.objectives.map(goal => ({
        name: app.objective(goal), count: Math.min(goal.count, g.data.progress[goal.objectiveId]) + '/' + goal.count,
    }));
    if (g.eventGoal) goals.push({ name: '完成三同',
        count: Math.min(g.data.matchCount, g.eventGoal.groups) + '/' + g.eventGoal.groups + ' 组' });
    const dish = g.objectives.length === 1 && app.config.recipesByDish.get(g.objectives[0].targetId);
    if (dish && !g.eventGoal && !app.hidden(dish)) {
        v.show('Orders/Dish', true);
        v.food('Orders/Dish', app.config.itemArt(dish.outputDishId));
        const limits = v.at('Orders/Limits');
        limits.setPosition(113, limits.position.y);
        limits.getComponent(UITransform).width = 145;
    }
    const goalBox = v.at('Orders/Goals').getComponent(UITransform);
    const rowHeight = goalBox.height, rows = Math.ceil(goals.length / 2);
    const extraGoalHeight = rows > 1 ? rowHeight : 0;
    if (extraGoalHeight) {
        goalBox.height += extraGoalHeight;
        v.at('Orders/Goals/Viewport').getComponent(UITransform).height = goalBox.height;
    }
    const list = v.list('Orders/Goals', rows * rowHeight);
    goals.forEach((goal, i) => {
        const row = kit.mount('GoalLine', list.content, (i % 2) * (goalBox.width + 9) / 2, Math.floor(i / 2) * rowHeight);
        row.text('Name', goal.name);
        row.text('Count', goal.count);
    });
    const orderBox = v.at('Orders').getComponent(UITransform);
    const extraOrderHeight = extraGoalHeight + showOrderIngredients(app, orderBox.height + extraGoalHeight);
    orderBox.height += extraOrderHeight;
    const station = g.rules.stationMechanisms.find((s) => g.rules.stationTargets(s).length),
        section = g.mechanism('SECTION_GATE');
    // The base prefab reserves one order row and a single-line hint. Optional controls borrow board height.
    for (const path of ['BoardHint', 'Station', 'Section']) {
        const node = v.at(path);
        node.setPosition(node.position.x, node.position.y - extraOrderHeight);
    }
    const board = v.at('Board');
    const controlsHeight = station || section ? v.at('Station').getComponent(UITransform).height + 4 : 0;
    const boardInset = extraOrderHeight + controlsHeight;
    board.setPosition(board.position.x, board.position.y - boardInset);
    board.getComponent(UITransform).height -= boardInset;
    v.at('Board/Tiles').getComponent(UITransform).height -= boardInset;
    if (g.level.requireBoardEmpty && g.mechanism('RECIPE_OFFER'))
        v.text('BoardHint', '交单时需清空棋盘，注意为配方留料。');
    if (g.cookbookIngredientIds.size) {
        const target = app.config.recipesByDish.get(g.data.cookbookDishId);
        const label = target && (app.hidden(target) ? '寻艺料理' : target.name);
        v.text('BoardHint', target ? '图鉴加做 · ' + label +
            (g.data.discoveries.includes(target.recipeId) ? ' · 已做成' : ' · 选取标记用料') :
            '带标记的食材可用于图鉴加做');
    }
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
    v.text('Board/Remaining', '剩余 ' + g.remainingBoard.length + ' · 可选 ' + g.selectable.length);
    const host = v.at('Board/Tiles'),
        box = host.getComponent(UITransform);
    const layout = servingLayout(g.data.board, g.data.sessionId, box.width, box.height, g.config.gridUnitsPerTile);
    const cues = boardCues(app);
    const surface: { node: Node; item: Item; choose: () => void }[] = [];
    for (const item of g.remainingBoard.sort((a, b) => a.layer - b.layer)) {
        const { x, y, angle } = layout.pose(item);
        const disabled = !g.available(item);
        const choose = () => {
            if (g.data.tray.length >= g.data.capacity && g.candidates().length) {
                app.offer();
                return;
            }
            if (disabled) {
                app.notify(
                    g.blocked(item)
                        ? '先移开盖住它的 ' + item.blockedBy.filter(id => g.remainingBoard.some(t => t.instanceId === id)).length + ' 张牌'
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
        const status = item.locked ? states.LOCKED : states[item.stateIds.find(id => !!states[id])];
        const boardCue = cues.get(item.instanceId);
        const ingredientCue = g.cookbookIngredientIds.has(item.instanceId) ? '加做用料' : boardCue;
        const cue = highlight.has(item.instanceId) ? '已选' : (app.hintActive && boardCue) || ingredientCue || '';
        const node = servingTile(app, host, item, x, y, layout.side, cue,
            status?.[0] ?? (item.guard ? '保鲜' : undefined));
        node.angle = angle;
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
    const accents = new Map<Node, boolean>();
    const append = (e: EventTouch) => {
        const entry = hit(e);
        if (!entry || entry.item === hovered) return;
        hovered = entry.item;
        // Crossing the exposed edge of a covered tile on the way to its top card is a gap in the stroke.
        if (path.length && !g.available(entry.item)) return;
        if (path.includes(entry) || path.length >= g.config.number('maxRecipeInputs')) {
            invalid = true;
            return;
        }
        path.push(entry);
        const accent = entry.node.getChildByName('Accent');
        accents.set(accent, accent.active);
        accent.active = true;
    };
    const clear = () => {
        for (const [node, active] of accents) node.active = active;
        accents.clear();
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

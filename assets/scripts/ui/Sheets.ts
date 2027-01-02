import { gameMessage, language, phrase } from './Language';
import { Label, UITransform } from 'cc';
import type { LabApp, Overlay } from './LabApp';
import type { Candidate } from '../domain/Recipes';
import { categories } from './Presentation';
import { palette, View } from './Kit';
import { pickTool, tile } from './GameView';
import { collectionNames, trialCaptions } from './Cookbook';
import { tutorialEntry } from './Tutorial';
const helpSheets: readonly Overlay['id'][] = ['UI08', 'UI09', 'UI11', 'UI13', 'UI15', 'UI17', 'UI26', 'UI30'];

// Keep the sheet bottom and its action buttons anchored when only a few choices are available.
function choiceList(v: View, path: string, length: number) {
    const node = v.at(path), box = node.getComponent(UITransform);
    const height = Math.min(box.height, Math.max(1, length));
    const spare = box.height - height;
    if (spare > 0) {
        const sheet = v.root;
        for (const child of sheet.children) {
            if (child.position.y < node.position.y) child.setPosition(child.position.x, child.position.y + spare);
        }
        sheet.setPosition(sheet.position.x, sheet.position.y - spare);
        sheet.getComponent(UITransform).height -= spare;
        box.height = height;
        v.at(path + '/Viewport').getComponent(UITransform).height = height;
    }
    return v.list(path, length);
}

function inputs(app: LabApp, view: View, ids: string[]): void {
    const host = view.at('Inputs'),
        { width: w, height } = host.getComponent(UITransform);
    const size = Math.min(height, (w + 7) / ids.length - 7);
    ids.forEach((id, i) => {
        const item = app.session.data.tray.find((row) => row.instanceId === id);
        if (item)
            tile(
                app,
                host,
                item,
                (w - ids.length * (size + 7) + 7) / 2 + i * (size + 7),
                0,
                size,
                size,
                () => {},
                () => {},
                { selected: true },
            );
    });
}
function craft(app: LabApp, row: Candidate): void {
    app.operate(() => {
        if (app.session.craft(row)) return true;
        app.sheets = [];
        app.notify('配方已变化，请重新打开候选');
        return true;
    });
}
function offers(app: LabApp, v: View): void {
    const { session: g, config } = app,
        rows = g.candidates(),
        selected = rows.find((c) => c.id === app.candidate) ?? rows[0];
    v.text('Count', phrase('{0} 个候选 · 选择一份确认', rows.length));
    const list = choiceList(v, 'Recipes', rows.length * 64);
    rows.forEach((r, i) => {
        const recipe = config.recipes.get(r.recipeId),
            hidden = app.hidden(recipe),
            card = app.kit.mount('OfferRow', list.content, 0, i * 64);
        card.tint('', r === selected ? palette.gold : hidden ? palette.lotus : palette.paper);
        if (hidden) card.image('Artwork', app.unknownArt(recipe.outputDishId), 'unknown');
        else card.food('Artwork', config.itemArt(recipe.outputDishId), config.item(recipe.outputDishId).iconKey);
        card.text('Name', hidden ? (config.journalsByDish.has(recipe.outputDishId) ? '寻艺盖碗' :
            phrase('未知{0}', categories[recipe.category])) : recipe.name);
        card.text(
            'Inputs',
            r.instanceIds
                .map((id) => config.item(g.data.tray.find((t) => t.instanceId === id).configId).name)
                .join(' ＋ '),
        );
        app.kit.tap(card.root, () => {
            app.candidate = r.id;
            hidden ? app.open('UI09', r.id) : app.render();
        });
    });
    v.button('Cancel', () => app.dismissOffer());
    if (!selected) {
        v.show('Confirm', false);
        return;
    }
    inputs(app, v, selected.instanceIds);
    const hidden = app.hidden(config.recipes.get(selected.recipeId));
    v.button(
        'Confirm',
        () => (hidden ? app.open('UI09', selected.id) : craft(app, selected)),
        hidden ? '查看线索' : phrase('确认制作 · 腾出 {0} 格', g.releasedSlots(selected)),
        hidden ? palette.vermilion : palette.cinnabar,
    );
}
function interaction(app: LabApp, v: View): void {
    const { session: g, config } = app,
        pairs = g.pairs().filter(row => row.config.actionType !== 'HINT'),
        selected = pairs.find((row) => row.id === app.pair) ?? pairs[0],
        list = choiceList(v, 'Pairs', pairs.length * 49);
    pairs.forEach((p, i) =>
        app.kit.mount('PairChoice', list.content, 0, i * 49).button(
            '',
            () => {
                app.pair = p.id;
                app.render();
            },
            p.config.name +
                ' · ' +
                config.item(g.data.tray.find((t) => t.instanceId === p.targetId).configId).name,
            p === selected ? palette.honey : palette.porcelain,
        ),
    );
    if (!selected) {
        v.text('Effect', '当前实例对不可用');
        v.show('Limit', false);
        v.show('Confirm', false);
        v.button('Cancel', () => app.close(), '返回');
        return;
    }
    inputs(app, v, [selected.sourceId, selected.targetId]);
    v.text('Effect', selected.config.feedback);
    const hint = selected.config.actionType === 'HINT';
    v.text(
        'Limit',
        hint
            ? '此交互提供线索'
            : phrase('每对最多使用 {0} 次 · {1}', selected.config.maxUsePerPair,
                selected.config.consumesInput ? '消耗所选食材' : '保留所选食材'),
    );
    v.button('Cancel', () => app.close(), hint ? '我知道了' : '取消');
    v.show('Confirm', !hint);
    v.button('Confirm', () => app.operate(() => g.confirmPair(selected)));
}
function toolTarget(app: LabApp, v: View, id: string): void {
    const g = app.session,
        tool = g.config.tools.get(id),
        station = g.rules.stationMechanisms.find((s) => s.mechanismId === id);
    const name = tool?.name ?? station.name,
        targets = tool ? g.toolTargets(id) : g.rules.stationTargets(station);
    const target = targets.find((t) => t.instanceId === app.toolTarget);
    v.text('Title', phrase('选择{0}目标', name));
    const columns = language === 'en' ? 4 : 5;
    const pitch = language === 'en' ? 80 : 64;
    const list = choiceList(v, 'Targets', Math.ceil(targets.length / columns) * (pitch - 1));
    targets.forEach((item, i) => {
        const select = () => {
            app.toolTarget = item.instanceId;
            app.render();
        };
        tile(app, list.content, item, (i % columns) * pitch, Math.floor(i / columns) * (pitch - 1), pitch - 4, pitch - 6, select, select, {
            selected: item === target,
        });
    });
    const effect = tool ? g.config.effects.get(tool.effectId) : g.rules.stationEffect(station);
    const stock = tool ? g.data.toolStocks[id] : station.params.uses - (g.data.mechanismUses[id] ?? 0);
    const message = {
        UNFREEZE: '将解除冰封并转为冷却',
        COOK: '将转为熟制',
        STATE_GUARD: '将获得保鲜保护',
        TRANSFORM: '将改变当前状态',
    };
    v.text(
        'Effect',
        (target
            ? phrase('{0}{1}', g.config.item(target.configId).name,
                message[effect.effectType] ?? '将从收集槽移出')
            : '请选择高亮的有效食材') +
            ' · ' + phrase('剩余 {0}', stock),
    );
    v.button('Cancel', () => app.close());
    v.button(
        'Confirm',
        target
            ? () =>
                  app.operate(() =>
                      tool
                          ? g.useTool(id, target.instanceId, app.toolRevision)
                          : g.useStation(id, target.instanceId, app.toolRevision),
                  )
            : undefined,
        phrase('确认使用{0}', name),
        target ? palette.cinnabar : palette.tan,
    );
}
function itemDetail(app: LabApp, v: View, id: string): void {
    const { session: g, config } = app,
        item = g.activeItems.find((i) => i.instanceId === id);
    v.button('Cancel', () => app.close());
    if (!item) {
        v.show('Confirm', false);
        return;
    }
    const cfg = config.item(item.configId);
    v.text('Title', cfg.name);
    v.food('Artwork', config.itemArt(cfg.id), cfg.iconKey);
    const tags = Array.from(config.itemTags.get(cfg.id) ?? []).map((id) => config.tags.get(id).name);
    const facts = item.stateIds.map((id) => {
        const s = config.states.get(id);
        if (s.exclusiveGroup === 'PREPARATION') return phrase('食材状态　{0}', s.name);
        const description = s.description.replace(/[A-Z_]{2,}/g, key => config.states.get(key)?.name ?? key);
        return s.name + ' · ' + description;
    });
    const note = cfg.inspectText ?? cfg.visualBrief;
    if (note) facts.unshift(note.startsWith(cfg.name + '｜') ? note.slice(cfg.name.length + 1) : note);
    if (item.locked) facts.push('锁定 · 暂不可选择');
    if (g.blocked(item)) facts.push('遮挡 · 移除上层食材后可选择');
    if (item.guard) facts.push(phrase('保鲜 · 还剩 {0} 次有效点击', item.guard));
    if (item.freeze) facts.push(phrase('冰封 · 还剩 {0} 次有效取料', item.freeze));
    if (item.protected) facts.push('受保护 · 部分效果无法移除');
    if (tags.length) facts.push(phrase('食材标签  {0}', tags.join('、')));
    const list = choiceList(v, 'Facts', facts.length * 50);
    facts.forEach((t, i) => app.kit.mount('FactRow', list.content, 0, i * 50).text('Text', t));
    const thaw = !g.toolReason('TOOL_THAW') && g.toolTargets('TOOL_THAW').some((i) => i.instanceId === id);
    if (!thaw) {
        v.at('Cancel').getComponent(UITransform).width = 331;
        v.at('Cancel/Caption').getComponent(UITransform).width = 325;
        v.tint('Cancel', palette.honey);
    }
    v.show('Confirm', thaw);
    v.button('Confirm', () => pickTool(app, 'TOOL_THAW'));
}
export function renderSheet(app: LabApp, overlay: Overlay, parent = app.kit.root): void {
    const { kit, session: g, config } = app,
        page = kit.mount(overlay.id, parent),
        id = overlay.key;
    if (overlay.id === 'UI10') {
        const r = config.recipes.get(id), dish = config.item(r.outputDishId);
        const menu = config.menu.get(dish.id);
        page.text('Category', menu ? config.cuisines.get(menu.cuisineId).name + '  /  ' + menu.tier :
            collectionNames[dish.collection] + '  /  首次收录');
        page.text('Name', dish.name);
        page.text('Record/Score', menu?.caption ?? trialCaptions[dish.id] ?? dish.visualBrief ?? dish.name);
        const materials = config.slots.get(r.recipeId).map(slot => {
            const name = slot.selectorType === 'ID' ? config.item(slot.selector).name : config.tags.get(slot.selector).name;
            return slot.count > 1 ? name + ' ×' + slot.count : name;
        });
        page.text('Record/Ingredients', materials.join('　·　'));
        page.food('Display/Artwork', config.itemArt(dish.id), dish.iconKey);
        page.button('Continue', () => app.continueDiscovery());
        return;
    }
    const v = new View(kit, page.at('Sheet'));
    if (helpSheets.includes(overlay.id)) {
        const helpX = v.root.getComponent(UITransform).width - 52;
        tutorialEntry(app, v.root, helpX, 12);
        const title = v.root.getChildByName('Title');
        if (title) title.getComponent(UITransform).width = helpX - title.position.x - 6;
    }
    switch (overlay.id) {
        case 'UI08':
            offers(app, v);
            break;
        case 'UI09': {
            const row = g.candidates().find((c) => c.id === id);
            v.button('Cancel', () => app.dismissOffer());
            v.show('Confirm', !!row);
            if (row) {
                const r = config.recipes.get(row.recipeId);
                const journal = config.journalsByDish.get(r.outputDishId);
                const layer = journal && app.progress.hint(journal.id);
                v.image('Artwork', app.unknownArt(r.outputDishId), 'unknown');
                v.text('Hint', journal ? (layer === 2 ? journal.reveal : layer === 1 ? journal.clue : journal.riddle) :
                    categories[r.category] + ' · ' + (r.hiddenHint ?? '需要进一步实验'));
                inputs(app, v, row.instanceIds);
                v.button('Confirm', () => craft(app, row), language === 'en' ? '确认制作' : undefined);
            }
            break;
        }
        case 'UI11':
            interaction(app, v);
            break;
        case 'UI13': {
            const tools = Array.from(config.tools.values()),
                list = v.list('Tools', tools.length * 66);
            tools.forEach((t, i) => {
                const row = kit.mount('ToolRow', list.content, 0, i * 66),
                    reason = g.toolReason(t.toolId);
                row.image('Artwork', t.iconKey);
                row.text('Name', t.name + ' ×' + g.data.toolStocks[t.toolId]);
                row.text('Detail', reason || t.precondition);
                row.at('Use/Caption').getComponent(Label).enableWrapText = false;
                row.button(
                    'Use',
                    reason ? undefined : () => pickTool(app, t.toolId),
                    reason ? '不可用' : '使用',
                    reason ? palette.tan : palette.vermilion,
                );
            });
            v.button('Return', () => app.close());
            break;
        }
        case 'UI15': {
            v.text('Status', app.levelTitle(g.level) + ' · 已保留当前进度');
            v.button('Continue', () => {
                app.resumeSound();
                app.close();
            }, language === 'en' ? '恢复实验' : undefined);
            v.button('Restart', () => app.confirm('重新开始实验？', () => app.restart()), '重新开始');
            v.button('Settings', () => app.go('UI21'));
            v.button('Exit', () => app.confirm('退出当前实验？', () => app.leave()));
            break;
        }
        case 'UI17': {
            v.text('Reason', gameMessage(g.data.failReason));
            const missing = g.objectives
                .filter((goal) => g.data.progress[goal.objectiveId] < goal.count)
                .map((goal) => app.objective(goal));
            if (g.eventGoal && g.data.matchCount < g.eventGoal.groups)
                missing.push(phrase('三同 {0}/{1} 组', g.data.matchCount, g.eventGoal.groups));
            v.text(
                'Remaining',
                missing.length ? phrase('未完成订单  {0}', missing.join('、')) : '调整食材的收集顺序，再次实验。',
            );
            v.button('Restart', () => app.restart());
            v.button('Exit', () => app.leave());
            break;
        }
        case 'UI23':
            v.text('Title', id);
            v.text(
                'Description',
                id.includes('清空')
                    ? '清空实验槽内的食材，已发现菜谱仍会保留。'
                    : id.includes('重新')
                      ? '将重置本局棋盘、收集槽、订单和道具。'
                      : '将放弃本次实验的局内进度，已发现菜谱仍会保留。',
            );
            v.button('Cancel', () => app.close());
            v.button('Confirm', () => {
                app.sheets.pop();
                overlay.action?.();
            });
            break;
        case 'UI26':
            toolTarget(app, v, id);
            break;
        case 'UI30':
            itemDetail(app, v, id);
            break;
    }
}

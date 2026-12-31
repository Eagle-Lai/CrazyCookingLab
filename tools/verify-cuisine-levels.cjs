// Replay the editable witnesses against the same domain classes used by Creator.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Config, TABLES } = require('../temp/domain/Config');
const { Game } = require('../temp/domain/Game');
const { Progress, PROFILE_KEY } = require('../temp/domain/Progress');
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const staging = process.argv[2];
const raw = staging ? read(path.join(staging, 'data.json')) : {};
function table(name, group = 'run') {
    if (staging) return raw[name];
    const folder = group === 'run' ? 'assets/resources/config' : 'config/luban/json/QA';
    return read(path.join(folder, name + '.json'));
}
const config = new Config(Object.fromEntries(TABLES.map(name => [name, table(name)])));
const negative = (name, change, message) => {
    const tables = Object.fromEntries(TABLES.map(key => [key, structuredClone(table(key))]));
    change(tables[name], tables);
    assert.throws(() => new Config(tables), message);
};
negative('Mode', (_, tables) => { delete tables.Mode; }, /Mode/);
negative('Art', rows => { rows[1].liveKey = rows[0].plannedKey; }, /Art/);
negative('Art', rows => { rows[0].bundle = 'resources'; }, /Art/);
negative('Ingredient', rows => { rows[0].artId = 'missing'; }, /Ingredient/);
negative('Level', rows => { rows[0].openAfter = rows[1].levelId; }, /正篇顺序或前置/);
negative('Level', rows => { rows.find(level => level.mode === 'LOCAL').openAfter = 'LEVEL_001'; }, /Route/);
negative('Journal', rows => { rows[0].rewardLevelId = 'LEVEL_001'; }, /Journal/);
const plans = staging ? read(path.join(staging, 'plans.json')) : null;
const witness = staging ? [] : table('LevelWitness', 'qa');
const checks = staging ? [] : table('LevelCheck', 'qa');
const byName = new Map([...config.items.values()].map(item => [item.name, item]));
const groupGoals = table('EventGoal');
// The first open triple in 葱香上席 should reveal a choice, not another free clear.
const scallionOrder = new Game(config, 'LEVEL_007', 'opening-triples');
const openingTriple = scallionOrder.recipes.triple(scallionOrder.selectable);
assert.equal(openingTriple.length, 3);
for (const item of openingTriple) assert.ok(scallionOrder.click(item.instanceId));
assert.equal(scallionOrder.data.matchCount, 1);
assert.equal(scallionOrder.recipes.triple(scallionOrder.selectable).length, 0);

function storage() {
    const files = new Map();
    return { files, writes: 0, fail: false,
        getItem(key) { return files.get(key) ?? null; },
        setItem(key, value) {
            if (this.fail) { this.fail = false; throw Error('test write failure'); }
            this.writes++;
            files.set(key, value);
        },
    };
}
// Current-rules regression cases that cannot run with the zero-stock shipping boards.
{
    const tables = Object.fromEntries(TABLES.map(name => [name, table(name)]));
    const flag = 'dishOccupiesSlot';
    assert.throws(() => new Config({ ...tables, GlobalSetting: tables.GlobalSetting.filter(r => r.key !== flag) }), /dishOccupiesSlot/);
    const edited = structuredClone(tables);
    edited.ConflictRule[0].resolution += '。';
    assert.equal(new Config(edited).version, config.version);
    edited.CookbookChallenge[0].ingredientIds.reverse();
    assert.notEqual(new Config(edited).version, config.version);
    const level = structuredClone(tables.Level);
    Object.assign(level[0].toolStocks, { TOOL_SHUFFLE: 1, TOOL_HINT: 1 });
    const equipped = new Config({ ...tables, Level: level });
    const disk = storage();
    const profile = new Progress(disk, equipped);
    const game = profile.newGame(level[0].levelId, 'tool-regression');
    assert.ok(game.useTool('TOOL_SHUFFLE'));
    profile.commit(game);
    const again = profile.restore(profile.profile.active);
    assert.deepEqual(again.snapshot(), game.snapshot());
    assert.ok(again.click(again.selectable[0].instanceId));
    const incomplete = game.snapshot();
    delete incomplete.effectKeys;
    assert.throws(() => profile.restore(incomplete), /存档/);
    const stale = new Progress(disk, equipped);
    profile.update(next => { next.settings.musicOn = false; });
    assert.throws(() => stale.update(next => { next.active = null; }), /其他窗口/);
    disk.files.set(PROFILE_KEY, '{bad');
    const recovery = new Progress(disk, equipped);
    assert.ok(recovery.damaged && recovery.backup);
    recovery.recover();
    assert.equal(recovery.profile.active.sessionId, game.data.sessionId);
    assert.equal(disk.files.get(PROFILE_KEY + '.damaged'), '{bad');
}
const disk = storage();
const progress = new Progress(disk, config);
const oldOrder = progress.newGame('DARK_02', 'before-menu-expansion');
assert.ok(oldOrder.click(oldOrder.selectable[0].instanceId));
const oldSnapshot = oldOrder.snapshot();
for (const version of ['SESSION-1-d7d5f264', 'SESSION-1-4acee75b', 'SESSION-1-d0b037b3']) {
    oldSnapshot.configVersion = version;
    assert.deepEqual(progress.restore(oldSnapshot).snapshot(), oldOrder.snapshot());
}
const observations = [];
function replay(level, steps, generate, profile = progress, suffix = '', existingGame) {
    const id = level.levelId;
    const game = existingGame ?? profile.newGame(id, id + suffix);
    const surface = game.selectable.filter(item => !game.cookbookIngredientIds.has(item.instanceId));
    assert.ok(surface.length >= 8 && surface.length <= 16, id + ' opening choices');
    assert.equal(new Set(surface.map(item => item.x + ',' + item.y)).size, surface.length, id + ' overlapping choices');
    assert.ok(new Set(surface.map(item => item.x)).size >= 3, id + ' board width');
    for (const item of game.data.board) {
        const covers = game.data.board.filter(t => t.layer > item.layer &&
            Math.abs(t.x - item.x) < config.gridUnitsPerTile && Math.abs(t.y - item.y) < config.gridUnitsPerTile);
        assert.deepEqual(item.blockedBy.slice().sort(), covers.map(t => t.instanceId).sort(), id + ' physical coverage');
    }
    const base = game.data.board.filter(item => !game.cookbookIngredientIds.has(item.instanceId));
    const coordinates = axis => base.map(t => t[axis]);
    const center = axis => (Math.min(...coordinates(axis)) + Math.max(...coordinates(axis))) / 2;
    const cx = center('x'), cy = center('y');
    assert.ok(base.some(t => Math.abs(t.x - cx) <= 1.5 && Math.abs(t.y - cy) <= 1.5),
        id + ' center must sit inside an ingredient face');
    const depth = new Map();
    for (const tile of [...game.data.board].sort((a,b) => b.layer - a.layer))
        depth.set(tile.instanceId, 1 + Math.max(0, ...tile.blockedBy.map(cover => depth.get(cover))));
    assert.ok(Math.max(...depth.values()) >= 3, id + ' playable stack depth');
    let commit;
    let groups = 0, clicks = 0, maxChainCraft = 0, freezing = 0;
    for (const [i, step] of steps.entries()) {
        const action = generate ? step[0] : step.action;
        let target = generate ? step[1] : step.target;
        let accepted;
        if (action === 'CRAFT') {
            const [recipeId, encodedIds] = target.split('|');
            const candidate = game.candidates().find(c => c.recipeId === recipeId &&
                (!encodedIds || JSON.stringify(c.instanceIds) === encodedIds));
            if (candidate) {
                target = recipeId + '|' + JSON.stringify(candidate.instanceIds);
                accepted = game.craft(candidate);
            }
        } else if (action === 'STROKE') {
            const ids = generate ? target : JSON.parse(target);
            accepted = game.collectStroke(ids, game.data.revision);
            clicks += ids.length;
            target = JSON.stringify(ids);
        } else {
            assert.equal(action, 'CLICK');
            accepted = game.click(target);
            clicks++;
        }
        assert.ok(accepted, JSON.stringify({id, i, action, target, state: game.data.state, tray: game.data.tray.map(x=>x.configId)}));
        const events = game.events.map(e => e.type);
        groups += events.filter(e => e === 'MatchResolved').length;
        freezing = Math.max(freezing, game.remainingBoard.filter(item => item.freeze > 0).length);
        maxChainCraft = Math.max(maxChainCraft, game.data.chainRecipes.length, ...game.events.filter(e=>e.type==='ChainEnded').map(e=>e.amount || 0));
        const record = { levelId:id, stepIndex:i+1, action, target, chainId:game.data.chainId,
            trayAfter:game.data.tray.length, expected:events.join(' / ') || game.data.state };
        if (generate) witness.push(record);
        else if (!suffix && process.env.UPDATE_CUISINE_WITNESS) observations.push(record);
        else if (!suffix) assert.deepEqual(record, step);
        commit = profile.commit(game);
    }
    assert.equal(game.data.state, 'WIN', id);
    assert.ok(Object.values(game.data.toolUses).every(n => n === 0));
    assert.ok(game.data.moves <= (level.moveLimit || Infinity) + game.data.extraMoves);
    if (level.requireBoardEmpty) assert.equal(game.remainingBoard.length, 0);
    const goal = groupGoals.find(g => g.levelId === id);
    if (goal) assert.ok(groups >= goal.groups, id + ' MatchResolved');
    if (id === 'DARK_03' && !suffix) assert.equal(freezing, 1);
    const result = {levelId:id,clicks,peakTray:game.data.peak,capacity:game.data.capacity,
        objectives:game.objectives.length + Number(!!goal),maxChainCraft,status:'PASS',
        detail:`域逻辑WIN；${groups}组三同；${game.data.moves-game.data.extraMoves}步，0道具，${progress.stars(game)}星。含新合同的关卡另按实际事件验收。`};
    if (generate) checks.push(result);
    else if (!suffix) assert.deepEqual(result, checks.find(r=>r.levelId===id));
    return { game, commit };
}
const stepsFor = id => staging ? plans[id] : witness.filter(row => row.levelId === id);
assert.deepEqual(config.baseIngredients.length, 348);
assert.equal(progress.current.levelId, 'LEVEL_001');
assert.equal(progress.darkLevels.length, 87);
assert.deepEqual([...config.modes.keys()], ['MAIN', 'LOCAL', 'DARK']);
assert.equal(config.challengeByDish.get('DISH_XIANG_01').levelId, 'LEVEL_001');
assert.equal(config.challengeByDish.get('DISH_XIANG_11').levelId, 'RT_XIANG_1_04');
assert.equal(config.challengeByDish.get('LAB_05').levelId, 'DARK_03');
assert.equal(config.challengeByDish.get('DISH_XIANG_12').levelId, 'LEVEL_002');
assert.equal(config.challengeByDish.size, config.recipes.size);
for (const [dishId, level] of config.challengeByDish) {
    if (config.cookbookChallenges.get(level.levelId)?.dishIds.includes(dishId)) continue;
    assert.ok(config.objectives.get(level.levelId).some(goal => goal.targetId === dishId && goal.type.startsWith('CRAFT')));
    if (!staging) assert.ok(stepsFor(level.levelId).some(row =>
        row.action === 'CRAFT' && row.target.startsWith(config.recipesByDish.get(dishId).recipeId + '|')));
}
for (const level of [...config.levelsByMode.get('LOCAL'), ...progress.darkLevels]) {
    assert.equal(progress.newGame(level.levelId, 'fresh-' + level.levelId).data.mode, level.mode);
    assert.equal(progress.isUnlocked(level.levelId, 'MAIN'), false);
}
const outOfOrder = new Progress(storage(), config);
for (const level of outOfOrder.mainLevels)
    assert.equal(outOfOrder.newGame(level.levelId, 'fresh-' + level.levelId).data.mode, 'MAIN');
const lastMain = outOfOrder.mainLevels.at(-1);
if (!staging) {
    replay(lastMain, stepsFor(lastMain.levelId), false, outOfOrder, '-out-of-order');
    assert.deepEqual(Object.keys(outOfOrder.profile.completedLevels), [lastMain.levelId]);
}
assert.equal(outOfOrder.current.levelId, 'LEVEL_001');
assert.equal(outOfOrder.mainComplete, false);
for (const level of progress.mainLevels) replay(level, stepsFor(level.levelId), !!staging);
assert.ok(progress.mainComplete);
for (const route of config.routes.values()) {
    const [one, two, three, four] = config.levelsByRoute.get(route.id);
    const first = replay(four, stepsFor(four.levelId), !!staging);
    assert.deepEqual(first.commit.journals, [four.rewardJournalId]);
    assert.ok(!progress.discoveredDish(config.journals.get(four.rewardJournalId).dishId));
    assert.ok(!progress.profile.completedLevels[one.levelId]);
    for (const level of [one, two, three]) replay(level, stepsFor(level.levelId), !!staging);
}
for (const level of progress.darkLevels) replay(level, stepsFor(level.levelId), !!staging);
assert.equal(Object.keys(progress.profile.completedLevels).length, config.levels.length);
assert.equal(Object.keys(progress.profile.journalRewards).length, 24);
assert.equal(new Progress(disk, config).profile.completedLevels.RT_XIANG_1_04.mode, 'LOCAL');
if (!staging) {
    const collected = new Set(progress.profile.discoveredDishIds);
    const makeExtra = (game, profile, dishId) => {
        const recipe = config.recipesByDish.get(dishId);
        for (const { selector } of config.slots.get(recipe.recipeId)) {
            if (game.data.tray.some(item => item.configId === selector)) continue;
            if (!config.isBase(selector)) {
                makeExtra(game, profile, selector);
                continue;
            }
            const item = game.selectable.find(item => item.configId === selector && game.cookbookIngredientIds.has(item.instanceId));
            assert.ok(item && game.click(item.instanceId), dishId + ' 加做食材 ' + selector);
            profile.commit(game);
        }
        const candidate = game.candidates().find(candidate => candidate.recipeId === recipe.recipeId);
        assert.ok(candidate && game.craft(candidate), dishId + ' 加做配方可确认');
        const saved = profile.commit(game);
        assert.ok(saved.discoveries.includes(dishId), dishId + ' 成菜立即收录');
        collected.add(dishId);
    };
    for (const { levelId, dishIds, ingredientIds } of config.cookbookChallenges.values()) {
        const level = config.levelIndex.get(levelId);
        const regular = progress.newGame(levelId, 'regular-' + levelId);
        const bonus = regular.selectable.filter(item => regular.cookbookIngredientIds.has(item.instanceId));
        assert.deepEqual(bonus.map(item => item.configId), ingredientIds, '从食单进入也有加做用料');
        for (const dishId of dishIds) {
            const save = storage();
            let profile = new Progress(save, config);
            let game = profile.newGame(levelId, 'cookbook-' + dishId, undefined, dishId);
            assert.deepEqual(game.objectives, regular.objectives, '加做料理不加入关卡必做目标');
            profile.commit(game);
            profile = new Progress(save, config);
            game = profile.restore(profile.profile.active);
            assert.equal(game.data.cookbookDishId, dishId);
            makeExtra(game, profile, dishId);
            assert.equal(game.open, true, '完成加做后仍可挑战原食单');
            assert.deepEqual(Object.keys(profile.profile.completedLevels), []);
            profile = new Progress(save, config);
            game = profile.restore(profile.profile.active);
            assert.ok(profile.discoveredDish(dishId));
            if (config.item(dishId).collection === 'PREP') {
                assert.ok(game.data.tray.some(item => item.configId === dishId), '备料可继续使用');
                const entree = dishIds.find(id => config.slots.get(config.recipesByDish.get(id).recipeId)
                    .some(slot => slot.selector === dishId));
                makeExtra(game, profile, entree);
            }
            assert.equal(game.data.tray.length, 0, '加做成品上桌后腾出收集槽');
            replay(level, stepsFor(levelId), false, profile, '-after-cookbook', game);
            assert.ok(profile.profile.completedLevels[levelId]);
        }
    }
    assert.equal(collected.size, config.recipes.size);
    const legacy = progress.newGame('LEVEL_004', 'before-cookbook').snapshot();
    delete legacy.cookbookDeal;
    legacy.board = legacy.board.filter(item => !item.instanceId.includes('_COOKBOOK_'));
    assert.deepEqual(progress.restore(legacy).snapshot(), legacy, '旧局按原棋盘恢复');
    console.log('Cookbook: all 30 extra dishes can be collected, saved, restored and followed by a main-level win.');
}
if (process.env.UPDATE_CUISINE_WITNESS) {
    const order = new Map(witness.map((row, i) => [row.levelId + ':' + row.stepIndex, i]));
    observations.sort((a, b) => order.get(a.levelId + ':' + a.stepIndex) - order.get(b.levelId + ':' + b.stepIndex));
    fs.writeFileSync(process.env.UPDATE_CUISINE_WITNESS, JSON.stringify(observations, null, 2));
}
assert.equal(config.levels.length,187);
assert.equal(checks.length,config.levels.length);
function craftName(game, name) {
    const c = game.candidates().find(c=>c.recipeId===byName.get(name).recipeId);
    assert.ok(c && game.craft(c),name);
}
const first = new Game(config,'LEVEL_001','alternate');
const seeds = config.seeds.get('LEVEL_001').map(x=>x.instanceId);
assert.equal(first.collectStroke([seeds[0],seeds[4]],first.data.revision),false);
assert.equal(first.click(seeds[6]),false);
for(const i of [2,6]) assert.ok(first.click(seeds[i]));
craftName(first,'辣椒炒肉');
for (const cap of ['T07_1','T01_1']) assert.ok(first.click('LEVEL_001_' + cap));
assert.ok(first.collectStroke(seeds.slice(3,6),first.data.revision));
for(const i of [0,1,7]) assert.ok(first.click(seeds[i]));
const remainingTriples = first.data.board.filter(item => item.instanceId.includes('_T')).length / 3;
for (const item of first.remainingBoard) assert.ok(first.click(item.instanceId));
assert.equal(first.data.state,'WIN');
assert.equal(first.data.matchCount,2 + remainingTriples);
assert.equal(first.data.peak,6);
assert.equal(checks.find(r=>r.levelId==='LEVEL_001').peakTray,6);
assert.equal(progress.stars(first),3);
const shared=new Game(config,'LEVEL_034','shared');
const fork = new Game(config, 'LEVEL_034', 'last-slot');
const sequence = fork.data.board.filter(item => item.instanceId.includes('_T'));
for (const tile of sequence.slice(0,5)) assert.ok(fork.click(tile.instanceId));
assert.equal(fork.data.tray.length, fork.data.capacity - 1);
const wrong = new Game(config, 'LEVEL_034', 'last-slot', fork.snapshot());
assert.ok(wrong.click('LEVEL_034_T03_2'));
assert.equal(wrong.data.state, 'FAIL');
assert.ok(fork.click(sequence[5].instanceId));
assert.ok(fork.open && fork.data.matchCount === 1);
const peel = new Game(config, 'LEVEL_001', 'cross-cover');
for (const cap of ['T07_1','T01_1']) assert.ok(peel.click('LEVEL_001_' + cap));
const bridge = peel.data.board.find(t => t.blockedBy.length === 2 && t.blockedBy.every(id =>
    peel.selectable.some(top => top.instanceId === id)));
assert.ok(bridge && !peel.click(bridge.instanceId));
assert.ok(peel.click(bridge.blockedBy[0]) && !peel.click(bridge.instanceId));
assert.ok(peel.click(bridge.blockedBy[1]) && peel.click(bridge.instanceId));
for (const item of shared.data.board.filter(i => i.instanceId.includes('_T'))) assert.ok(shared.click(item.instanceId));
// Hold the two portions of sauce/starch before using the sixth slot for the scored fish.
for(const n of ['鲤鱼','淀粉','糖醋汁','淀粉','糖醋汁','花刀鳜鱼']){
    const item=shared.selectable.find(x=>x.configId===byName.get(n).id);
    assert.ok(item && shared.click(item.instanceId),n);
}
assert.equal(shared.data.peak,6);
craftName(shared,'松鼠鳜鱼');craftName(shared,'糖醋鲤鱼');
assert.equal(shared.data.state,'WIN');

function labProduce(profile, game, dishId) {
    const recipe = config.recipesByDish.get(dishId);
    for (const slot of config.slots.get(recipe.recipeId)) {
        if (config.items.get(slot.selector).collection === 'PREP') labProduce(profile, game, slot.selector);
        else for (let i = 0; i < slot.count; i++) assert.ok(game.addIngredient(slot.selector));
    }
    craftName(game, config.item(dishId).name);
    return profile.commit(game).discoveries;
}

const lab = progress.newGame(null, 'yan');
const journal = config.journalsByDish.get('DISH_MIN_04');
assert.equal(progress.received(journal.id), true);
assert.equal(progress.discoveredDish(journal.dishId), false);
progress.reveal(journal.id, 1);
assert.equal(progress.hint(journal.id), 1);
progress.reveal(journal.id, 2);
const stateBefore = disk.files.get(PROFILE_KEY);
const seasonings = ['鲜肉馅', '清汤'];
for (const name of ['澄面饺皮', ...seasonings]) assert.ok(lab.addIngredient(byName.get(name).id));
assert.ok(!lab.candidates().some(candidate => candidate.recipeId === journal.recipeId));
for (let round = 0; round < 2; round++) {
    lab.clearLab();
    const tray = [lab.data.tray.length];
    for (const n of ['猪瘦肉','地瓜粉']) assert.ok(lab.addIngredient(byName.get(n).id));
    tray.push(lab.data.tray.length);
    assert.equal(lab.addIngredient(byName.get('手打燕皮').id), false);
    craftName(lab,'手打燕皮');
    assert.deepEqual(progress.commit(lab).discoveries, round ? [] : ['PREP_48948F9253']);
    tray.push(lab.data.tray.length);
    for (const n of seasonings) assert.ok(lab.addIngredient(byName.get(n).id));
    tray.push(lab.data.tray.length);
    const candidate = lab.candidates().find(c => c.recipeId === journal.recipeId);
    assert.ok(candidate);
    lab.cancelOffer();
    assert.equal(lab.data.tray.length, 3);
    const before = disk.files.get(PROFILE_KEY);
    assert.ok(lab.craft(candidate));
    assert.equal(lab.craft(candidate), false);
    if (!round) {
        disk.fail = true;
        assert.throws(() => progress.commit(lab), /test write failure/);
        assert.equal(disk.files.get(PROFILE_KEY), before);
        assert.equal(progress.discoveredDish(journal.dishId), false);
    }
    assert.deepEqual(progress.commit(lab).discoveries, round ? [] : [journal.dishId]);
    tray.push(lab.data.tray.length);
    assert.deepEqual(tray, [0,2,1,3,1]);
}
assert.notEqual(disk.files.get(PROFILE_KEY), stateBefore);
const restarted = new Progress(disk, config);
assert.ok(restarted.received(journal.id) && restarted.discoveredDish(journal.dishId));
assert.equal(restarted.hint(journal.id), 2);
const old = storage();
const key = 'crazy-cooking.profile.v1';
const legacy = JSON.stringify({ schemaVersion: 1, selectedTab: 'book', completedLevels: {
    LEVEL_001: { bestStars: 3, bestScore: 210 }
}, discoveredRecipeIds: ['R_DISH_MIN_04'], tutorialFlags: { triple: 'done' },
processedResultIds: ['old-session'], settings: { musicOn: false, masterVolume: .26, highContrast: true },
active: { configVersion: 'V1.0-dead', levelId: 'LEVEL_001', sessionId: 'old-session' } });
old.files.set(key, legacy);
const upgraded = new Progress(old, config);
assert.equal(upgraded.profile.selectedTab, 'book');
assert.equal(upgraded.profile.settings.masterVolume, .26);
assert.equal(upgraded.profile.settings.highContrast, true);
assert.equal(upgraded.profile.legacyActive, true);
assert.deepEqual(upgraded.profile.completedLevels, {});
assert.deepEqual(upgraded.profile.discoveredDishIds, []);
assert.equal(old.files.get(key), legacy);
const corrupt = storage();
corrupt.files.set(key, '{broken');
assert.equal(new Progress(corrupt, config).readError, true);
assert.equal(corrupt.files.has(PROFILE_KEY), false);

const live = storage();
const newPlayer = new Progress(live, config);
const early = newPlayer.newGame('DARK_01', 'monster-early');
for (const id of ['ING_SHRIMP']) assert.equal(early.addIngredient(id), false);
for (const name of ['蒜瓣', '糖霜']) {
    const item = early.selectable.find(chip => chip.configId === byName.get(name).id);
    assert.ok(item && early.click(item.instanceId));
    newPlayer.commit(early);
}
craftName(early, '糖霜蒜山');
assert.ok(early.open);
assert.equal(early.data.matchCount, 0);
assert.deepEqual(newPlayer.commit(early).discoveries, ['LAB_03']);
const persisted = live.files.get(PROFILE_KEY);
const profile = new Progress(live, config);
const fromDisk = profile.restore(profile.profile.active);
if (config.version === 'SESSION-1-ef463eb2') {
    const beforeOpenModes = { ...profile.profile.active, configVersion: 'SESSION-1-ce1e81fd' };
    assert.deepEqual(profile.restore(beforeOpenModes).snapshot(), fromDisk.snapshot());
}
assert.equal(fromDisk.data.levelId, 'DARK_01');
assert.equal(fromDisk.data.progress.DARK_01_O1, 1);
assert.equal(fromDisk.data.matchCount, 0);
assert.deepEqual(profile.commit(profile.newGame(null, 'other-lab')).discoveries, []);
assert.equal(live.files.get(PROFILE_KEY), persisted);
const firstTea = profile.newGame(null, 'tea-lab');
assert.deepEqual(labProduce(profile, firstTea, 'LAB_05'), ['LAB_05']);
assert.ok(!firstTea.events.some(event => event.effectId === 'FX_TEA_FIRST'));
assert.equal(profile.profile.active.sessionId, early.data.sessionId);
profile.update(next => { next.active = null; });
const afterLab = replay(config.levelIndex.get('DARK_03'), stepsFor('DARK_03'), false, profile, '-after-lab');
assert.ok(!afterLab.game.data.effectUses.FX_TEA_FIRST);
assert.equal(profile.current.levelId, 'LEVEL_001');

const fresh = storage();
const freezeProgress = new Progress(fresh, config);
const freezeLevel = config.levelIndex.get('DARK_03');
const freeze = freezeProgress.newGame(freezeLevel.levelId, 'tea');
for (const step of stepsFor(freezeLevel.levelId)) {
    const action = step.action ?? step[0], target = step.target ?? step[1];
    if (action === 'CRAFT') {
        craftName(freeze, '葱香茶雪');
        freezeProgress.commit(freeze);
        break;
    }
    assert.equal(action, 'CLICK');
    assert.ok(freeze.click(target));
    freezeProgress.commit(freeze);
}
const snapshot = new Progress(fresh, config).profile.active;
const restored = freezeProgress.restore(snapshot);
const frozen = restored.remainingBoard.find(item => item.freeze === 2);
assert.ok(frozen);
assert.equal(restored.click(frozen.instanceId), false);
assert.equal(frozen.freeze, 2);
for (const remaining of [1, 0]) {
    assert.ok(restored.click(restored.selectable[0].instanceId));
    assert.equal(frozen.freeze, remaining);
    freezeProgress.commit(restored);
}
assert.ok(frozen.stateIds.includes('CHILLED'));
freezeProgress.update(next => { next.active = null; });
assert.ok(!replay(freezeLevel, stepsFor(freezeLevel.levelId), false, freezeProgress, '-retry').game.data.effectUses.FX_TEA_FIRST);
const fourth = config.levelIndex.get('RT_XIANG_1_04');
const repeat = replay(fourth, stepsFor(fourth.levelId), false, progress, '-repeat');
assert.deepEqual(repeat.commit.journals, []);
const writes = disk.writes;
assert.equal(progress.commit(repeat.game).firstWin, false);
assert.equal(disk.writes, writes);
const discoveredFirst = new Progress(storage(), config);
const sugarJournal = config.journals.get(fourth.rewardJournalId);
assert.deepEqual(labProduce(discoveredFirst, discoveredFirst.newGame(null, 'sugar-lab'), sugarJournal.dishId), [sugarJournal.dishId]);
assert.ok(!discoveredFirst.received(sugarJournal.id));
replay(config.levelIndex.get('LEVEL_001'), stepsFor('LEVEL_001'), false, discoveredFirst, '-discover-first');
const later = replay(fourth, stepsFor(fourth.levelId), false, discoveredFirst, '-discover-first');
assert.deepEqual(later.commit.journals, [sugarJournal.id]);
assert.ok(discoveredFirst.discoveredDish(sugarJournal.dishId) && discoveredFirst.received(sugarJournal.id));

const thresholds = new Progress(storage(), config);
const kitchen = thresholds.newGame(null, 'seals');
for (const row of [...config.menu.values()].filter(card => card.cuisineId === 'XIANG')) {
    kitchen.clearLab();
    if (thresholds.cuisineCounts('XIANG').found === 19) assert.equal(thresholds.cuisineCounts('XIANG').seal, false);
    if (thresholds.cuisineCounts('XIANG').rare === 2) assert.equal(thresholds.cuisineCounts('XIANG').folio, false);
    labProduce(thresholds, kitchen, row.dishId);
}
assert.equal(thresholds.cuisineCounts('XIANG').seal, true);
assert.equal(thresholds.cuisineCounts('XIANG').folio, true);
for (const row of [...config.journals.values()].filter(row => !thresholds.discoveredDish(row.dishId))) {
    kitchen.clearLab();
    if (thresholds.rareCount === 23) assert.equal(thresholds.revisit, false);
    labProduce(thresholds, kitchen, row.dishId);
}
assert.equal(thresholds.revisit, true);

if(staging) fs.writeFileSync(path.join(staging,'replay.json'),JSON.stringify({LevelWitness:witness,LevelCheck:checks}));
console.log(`${config.levels.length} domain replays, ${witness.length} actions. Two opening orders, full-tray fish, tea freeze, two-confirm lab and actual profile writes, migration, recovery, idempotent rewards and collection thresholds passed.`);


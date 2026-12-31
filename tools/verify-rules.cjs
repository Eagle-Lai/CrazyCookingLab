const assert = require('node:assert/strict');
const fs = require('node:fs');
const { Config, LEGACY_TABLES } = require('../temp/domain/Config');
const { EffectQueue } = require('../temp/domain/Effects');
const { Game } = require('../temp/domain/Game');
const { Progress } = require('../temp/domain/Progress');

const tables = Object.fromEntries(LEGACY_TABLES.map(name => [name,
    JSON.parse(fs.readFileSync('assets/resources/config/' + name + '.json', 'utf8'))]));
const config = new Config(tables, true);
const qa = name => JSON.parse(fs.readFileSync('config/luban/json/QA/' + name + '.json', 'utf8'));
function lab(ids, insert = true) {
    const g = new Game(config, null, 'lab');
    const items = ids.map((row, i) => {
        const [token, states] = Array.isArray(row) ? row : [row, null];
        const id = token.startsWith('DISH_') ? token : 'ING_' + token;
        return { instanceId: 'i' + i, configId: id, stateIds: states ?? [...config.item(id).defaultStates],
            sequence: i + 1, x: i, y: 0, layer: 0, blockedBy: [], locked: false, removed: false };
    });
    if (insert) { g.data.tray = items; g.data.sequence = items.length; g.touch(); }
    return { g, items };
}
const match = (g, n) => g.candidates().find(row => row.recipeId === 'RECIPE_' + n);
const make = (g, n) => { const candidate = match(g, n); assert.ok(candidate, n); assert.ok(g.craft(candidate)); };
function fixture(ids, overrides = {}) {
    const { items } = lab(ids, false);
    const levelId = 'LEVEL_TEST';
    const cfg = new Config({
        ...tables,
        Level: [...tables.Level, { ...tables.Level[0], levelId, seed: 42, sortIndex: 99,
            requireBoardEmpty: false, moveLimit: 0, boardItemCount: items.length, mechanismIds: ['MECH_003'],
            ...overrides }],
        BoardInstance: [...tables.BoardInstance, ...items.map(item => ({ ...item, levelId }))],
        LevelObjective: [...tables.LevelObjective, { ...tables.LevelObjective[0], levelId, objectiveId: 'TEST_GOAL',
            count: 99, ...overrides.goal }],
    }, true);
    return new Game(cfg, levelId, 'test');
}
const cases = [
    () => { const { g } = lab(['TOMATO','BREAD','LETTUCE','TOMATO','TOMATO']);
        g.resolveTriples(); assert.deepEqual(g.data.tray.map(i => i.configId), ['ING_BREAD','ING_LETTUCE']);
        assert.equal(match(g, 'N001'), undefined); },
    () => { const { g } = lab(['TOMATO','LETTUCE','BREAD']); make(g, 'N001');
        assert.equal(g.data.tray[0].configId, 'DISH_N001'); },
    () => { const { g } = lab(['FLATBREAD','CHEESE','FISH']); assert.equal(match(g, 'N008').kind, 'ALTERNATIVE'); },
    () => { assert.ok(match(lab(['APPLE','HONEY','APPLE']).g, 'N080'));
        assert.equal(match(lab(['APPLE','HONEY']).g, 'N080'), undefined); },
    () => { const { g } = lab(['DURIAN','STINKYTOFU','CHOCOLATE']); make(g, 'D002');
        assert.deepEqual(g.data.discoveries, ['RECIPE_D002']); },
    () => { const { g } = lab(['BREAD','BEEF']); assert.equal(g.candidates().length, 0); assert.equal(g.data.tray.length, 2); },
    () => { const { g, items } = lab(['BREAD',['BEEF',['RAW','FROZEN']],'CHEESE']);
        assert.equal(match(g, 'N002'), undefined); g.applyState(items[1], 'CHILLED'); assert.ok(match(g, 'N002')); },
    () => { const { g } = lab(['TOMATO','TOMATO',['TOMATO',['RAW','CHILLED']]]);
        g.resolveTriples(); assert.equal(g.data.tray.length, 3); },
    () => { const { g } = lab(['LEMON','COLA',['ICE',['NORMAL']]]); assert.equal(match(g, 'N069'), undefined); },
    () => { const { g } = lab(['DISH_N003','STRAWBERRY','CREAM']); make(g, 'N004');
        assert.deepEqual(g.data.tray.map(item => item.configId), ['DISH_N004']); },
    () => { const { g } = lab(['BREAD','BEEF','CHEESE','TOMATO']);
        assert.deepEqual(g.candidates().map(c => c.recipeId).sort(),
            ['N002','N014','N081','N086','N088'].map(id => 'RECIPE_' + id));
        const stale = match(g, 'N014'); make(g, 'N002'); assert.ok(!g.craft(stale));
        assert.ok(g.data.tray.some(i => i.configId === 'ING_TOMATO')); },
    () => { const { g } = lab(['FLATBREAD','DURIAN','STINKYTOFU','LAOGANMA']); assert.ok(match(g, 'D034')); },
    () => { const g = fixture(['BREAD','BEEF','CHEESE'], { trayCapacity: 3 });
        for (const item of g.remainingBoard) assert.ok(g.click(item.instanceId));
        assert.equal(g.data.state, 'RECIPE_OFFER'); g.cancelOffer(); assert.ok(g.open); assert.ok(match(g, 'N002')); },
    () => { const { g, items } = lab(['ICE','MILK']); assert.ok(g.confirmPair(g.pairs().find(p => p.config.interactionId === 'INT_019')));
        assert.ok(items[1].stateIds.includes('CHILLED')); assert.equal(g.data.tray.length, 2); },
    () => { const g = fixture(['BREAD','BEEF','CHEESE']);
        for (const item of g.remainingBoard) assert.ok(g.click(item.instanceId));
        const before = JSON.stringify(g.data.tray); g.cancelOffer(); assert.equal(JSON.stringify(g.data.tray), before); },
    () => { const g = fixture(['TOMATO','BEEF']); assert.ok(g.click('i0')); assert.ok(!g.click('i0'));
        assert.equal(g.data.moves, 1); assert.equal(g.data.tray.length, 1); },
    () => {
        const { g } = lab([]);
        const effect = config.effects.get('E_SCORE');
        const previous = effect.maxTriggerPerLevel;
        effect.maxTriggerPerLevel = 100;
        try {
            const queue = new EffectQueue(g);
            queue.enqueue('E_SCORE', 'ON_CRAFT', 'depth9', undefined, 9);
            queue.enqueue('E_SCORE', 'ON_CRAFT', 'source0');
            for (let i = 0; i < 65; i++) queue.enqueue('E_SCORE', 'ON_CRAFT', 'source' + i);
            assert.ok(queue.drain());
            assert.equal(g.data.score, 64 * effect.params.bonus);
            assert.equal(queue.length, 0);
            assert.ok(g.events.some(event => event.type === 'EffectLimitReached'));
        } finally { effect.maxTriggerPerLevel = previous; }
    },
    () => { const { g } = lab(['TOMATO','LETTUCE','BREAD']); const old = match(g, 'N001');
        g.removeTray([old.instanceIds[0]]); const before = JSON.stringify(g.data.tray); assert.ok(!g.craft(old));
        assert.equal(JSON.stringify(g.data.tray), before); },
    () => { const g = fixture(['TOMATO']); assert.ok(g.click('i0')); assert.equal(g.data.state, 'FAIL'); },
    () => { const { items } = lab(['TOMATO','EGG']); items[0].blockedBy = ['i1']; items[1].blockedBy = ['i0'];
        assert.throws(() => config.validateBoard(items), /遮挡/); },
    () => { const { g, items } = lab([['TOMATO',['RAW','CHILLED']]]); g.applyState(items[0], 'COOKED');
        assert.deepEqual(items[0].stateIds.sort(), ['CHILLED','COOKED']); },
    () => { const { g } = lab(['ICE','MILK']); const p = g.pairs().find(p => p.config.interactionId === 'INT_019');
        assert.ok(g.confirmPair(p)); assert.ok(!g.confirmPair(p)); assert.equal(g.data.score, 0); },
    () => { const { g } = lab(['DISH_D001','DISH_D002']); make(g, 'D035');
        assert.deepEqual(g.data.tray.map(item => item.configId), ['DISH_D035']); },
    () => { const { g } = lab(['APPLE','APPLE','HONEY']); const c = match(g, 'N080');
        assert.equal(new Set(c.instanceIds).size, 3); make(g, 'N080'); },
];
const boundary = qa('BoundaryCase_边界测试');
assert.equal(cases.length, boundary.length);
cases.forEach((test, i) => { try { test(); } catch (error) { throw Error(boundary[i].caseId, { cause: error }); } });
console.log('24 workbook boundary cases: passed.');

const g = fixture([['EGG',['RAW','FROZEN']],'TOMATO','TOMATO','TOMATO'], {
    moveLimit: 3, toolStocks: { ...tables.Level[0].toolStocks, TOOL_THAW: 1 },
    goal: { count: 3, targetId: 'ING_TOMATO' },
});
assert.ok(!g.click('i0'));
assert.ok(!g.useTool('TOOL_THAW', 'i1'));
assert.equal(g.data.toolStocks.TOOL_THAW, 1);
assert.ok(g.useTool('TOOL_THAW', 'i0'));
assert.equal(g.data.toolStocks.TOOL_THAW, 0);
assert.ok(g.remainingBoard[0].stateIds.includes('CHILLED'));
const machine = new Map();
const store = new Progress({ getItem: k => machine.get(k) ?? null, setItem: (k,v) => machine.set(k,v) }, g.config);
assert.ok(g.click('i1')); store.commit(g);
const resumed = new Game(g.config, g.level.levelId, 'test', store.profile.active);
assert.ok(!resumed.click('i1')); assert.ok(resumed.click('i2')); assert.ok(resumed.click('i3'));
assert.equal(resumed.data.state, 'WIN');
assert.equal(resumed.movesLeft, 0);
store.commit(resumed); store.commit(resumed);
assert.deepEqual(store.profile.processedResultIds, ['test']);
assert.equal(store.profile.active, null);
console.log('Tool validation, save/restore, exact last move, idempotent result: passed.');

const stocked = { ...tables.Level[0].toolStocks, TOOL_UNDO: 1, TOOL_REMOVE: 1, TOOL_SHUFFLE: 1,
    TOOL_EXPAND: 1, TOOL_HINT: 1, TOOL_COOK: 1, TOOL_MOVE: 1, TOOL_DELIVER: 1, TOOL_GUARD: 1,
};
{
    const session = fixture(['TOMATO','BREAD','LETTUCE','EGG','APPLE'], {
        toolStocks: stocked, moveLimit: 6,
        goal: { type: 'COLLECT_ITEM', eventTypes: ['ItemCollected'], count: 99 },
    });
    assert.ok(session.useTool('TOOL_EXPAND'));
    assert.equal(session.data.capacity, session.level.trayCapacity + 1);
    assert.ok(session.useTool('TOOL_MOVE'));
    assert.equal(session.movesLeft, 11);
    assert.ok(session.useTool('TOOL_SHUFFLE'));
    assert.ok(session.click('i0'));
    assert.ok(session.useTool('TOOL_UNDO'));
    assert.equal(session.data.moves, 0);
    assert.ok(session.click('i0'));
    assert.equal(session.data.progress.TEST_GOAL, 1);
    assert.ok(session.click('i1'));
    assert.ok(session.click('i2'));
    assert.ok(session.useTool('TOOL_HINT'));
    assert.match(session.events.find(e => e.type === 'ToolUsed').message, /可确认/);
    make(session, 'N001');
    assert.ok(session.useTool('TOOL_DELIVER', session.data.tray[0].instanceId));
    assert.equal(session.data.tray.length, 0);
    assert.ok(session.useTool('TOOL_GUARD', 'i3'));
    const egg = session.remainingBoard.find(item => item.instanceId === 'i3');
    assert.equal(egg.guard, 3);
    assert.ok(!session.applyState(egg, 'SPOILED'));
    assert.ok(session.useTool('TOOL_COOK', 'i3'));
    assert.ok(egg.stateIds.includes('COOKED'));
    assert.ok(session.click('i3'));
    assert.ok(session.useTool('TOOL_REMOVE', 'i3'));
    assert.equal(session.data.tray.length, 0);
}
console.log('All 10 tool handlers: passed.');

const triples = qa('TripleCoverage_三食材覆盖');
const quads = qa('QuadCoverageSample_四食材样本');
const pairs = qa('PairCoverage_双食材覆盖');
for (const row of pairs) {
    const { g } = lab(row.combinationKey.split('+').map(id => id.slice(4)));
    assert.deepEqual([...new Set(g.candidates().map(c => c.recipeId))].sort(), row.recipeIds.slice().sort(), row.combinationKey);
    assert.deepEqual([...new Set(g.pairs().map(p => p.config.interactionId))].sort(), row.interactionIds.slice().sort(), row.combinationKey);
}
for (const row of [...triples, ...quads]) {
    const { g } = lab(row.combinationKey.split('+').map(id => id.slice(4)));
    g.resolveTriples();
    const tray = new Map(g.data.tray.map(item => [item.instanceId, item.configId]));
    const keys = new Set(g.candidates().map(c => c.recipeId + '@' + c.instanceIds.map(id => tray.get(id)).sort().join('+')));
    assert.deepEqual([...keys].sort(), row.candidateKeys.slice().sort(), row.combinationKey);
}
console.log(pairs.length + ' pairs, ' + triples.length + ' triples and ' + quads.length + ' four-ingredient samples: passed.');



// Gestures are atomic and preserve the original click, order and recipe semantics.
{
    const session = fixture(['TOMATO','TOMATO','TOMATO','EGG'], { moveLimit: 4 });
    assert.ok(session.click('i0'));
    const before = session.snapshot();
    for (const path of [['i1','i3'], ['i1','i1'], ['i0','i1']]) {
        assert.equal(session.collectStroke(path, before.revision), false);
        assert.deepEqual(session.snapshot(), before);
    }
    assert.equal(session.collectStroke(['i1','i2'], before.revision - 1), false);
    assert.ok(session.collectStroke(['i1','i2'], before.revision));
    assert.equal(session.data.tray.length, 0);
    assert.equal(session.data.matchCount, 1);
    assert.equal(session.movesLeft, 2);
    assert.deepEqual(new Game(session.config, session.level.levelId, 'test', session.snapshot()).snapshot(), session.snapshot());
}
{
    const session = fixture(['BREAD','LETTUCE','TOMATO','EGG']);
    assert.ok(session.click('i0'));
    assert.ok(session.collectStroke(['i1','i2'], session.data.revision));
    assert.equal(session.data.tray.length, 3);
    assert.deepEqual(session.data.discoveries, []);
    make(session, 'N001');
    assert.deepEqual(session.data.tray.map(item => item.configId), ['DISH_N001']);
}
console.log('Swipe: adjacent match, offered recipe, saved move, invalid routes and snapshot replay passed.');


// Greedy collection in the opening puzzle fills all six slots with three incomplete pairs.
{
    const game = new Game(config, 'LEVEL_001', 'opening-trap');
    for (const index of [1, 2, 4, 3, 5, 7]) {
        const instance = 'LEVEL_001_I' + String(index).padStart(3, '0');
        assert.ok(game.click(instance));
    }
    assert.equal(game.data.state, 'FAIL');
    assert.deepEqual(game.data.tray.map(item => item.configId).sort(),
        ['ING_EGG','ING_EGG','ING_STRAWBERRY','ING_STRAWBERRY','ING_TOMATO','ING_TOMATO']);
    assert.match(game.data.failReason, /槽已满/);
}

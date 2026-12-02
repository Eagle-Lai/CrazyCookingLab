const assert = require('node:assert/strict');
const fs = require('node:fs');
const { Config, LEGACY_TABLES } = require('../temp/domain/Config');
const { Game } = require('../temp/domain/Game');
const { EffectQueue } = require('../temp/domain/Effects');

const tables = Object.fromEntries(LEGACY_TABLES.map(name => [name,
    JSON.parse(fs.readFileSync('assets/resources/config/' + name + '.json', 'utf8'))]));
function prepare(ids, mechanisms, options = {}, alter = () => {}) {
    const levelId = 'SMOKE_EXTRA';
    const overrides = new Map(mechanisms.map(([id, params]) => [id, params]));
    const board = ids.map((id, i) => ({
        ...tables.BoardInstance[0], instanceId: 'i' + i, levelId, x: i, y: 0, layer: 0, blockedBy: [], configId: 'ING_' + id,
        stateIds: tables.Ingredient.find(item => item.id === 'ING_' + id).defaultStates,
    }));
    alter(board);
    const config = new Config({
        ...tables,
        Level: [...tables.Level, { ...tables.Level[0], levelId, sortIndex: 100, boardItemCount: board.length,
            mechanismIds: [...overrides.keys()], ...options }],
        LevelMechanism: tables.LevelMechanism.map(row => ({ ...row,
            params: { ...row.params, ...overrides.get(row.mechanismId) },
        })),
        BoardInstance: [...tables.BoardInstance, ...board],
        LevelObjective: [...tables.LevelObjective, { ...tables.LevelObjective[0], levelId, objectiveId: 'EXTRA_GOAL',
            count: 999, ...options.goal }],
    }, true);
    return new Game(config, levelId, 'fixture');
}

{
    const g = prepare(['TOMATO', 'EGG'], [
        ['MECH_006',{targetInstanceIds:['i0']}], ['MECH_013',{}], ['MECH_039',{ count: 1 }],
    ], { toolStocks: { ...tables.Level[0].toolStocks, TOOL_THAW: 1 } });
    assert.ok(!g.click('i0'));
    assert.ok(g.useTool('TOOL_THAW', 'i0'));
    assert.ok(g.useStation('MECH_013', 'i0', g.data.revision));
    assert.equal(g.data.progress.MECH_039, 1);
    assert.ok(g.remainingBoard[0].stateIds.includes('COOKED'));
}
{
    const g = prepare(['FLOUR','TOMATO'], [['MECH_007',{targetInstanceIds:['i0']}]],
        {}, board => { board[0].layer = 1; board[1].blockedBy = ['i0']; });
    assert.ok(g.click('i0'));
    assert.equal(g.data.moves, 0);
    assert.equal(g.data.tray.length, 0);
    assert.equal(g.selectable[0].instanceId, 'i1');
}
{
    const g = prepare(['TOMATO','TOMATO','TOMATO','EGG'], [
        ['MECH_009',{turns:1,targetInstanceIds:['i3']}],
        ['MECH_027',{ count: 1,targetInstanceIds:['i3']}],
    ]);
    assert.ok(g.click('i0')); assert.ok(g.click('i1')); assert.ok(g.click('i2'));
    assert.ok(g.selectable.some(item => item.instanceId === 'i3'));
}
{
    const g = prepare(['TOMATO','TOMATO','TOMATO','EGG'], [
        ['MECH_009',{turns:1,targetInstanceIds:['i3']}], ['MECH_008',{}],
    ]);
    assert.ok(g.click('i0'));
    const changed = g.remainingBoard.find(item => item.instanceId === 'i3');
    assert.ok(changed.stateIds.includes('SPOILED'));
    assert.notEqual(changed.x, 3);
}
{
    const g = prepare(['TOMATO','TOMATO','TOMATO','EGG'], [
        ['MECH_030',{ instanceWaves: {i0:1,i1:1,i2:1,i3:2} }],
    ]);
    assert.ok(!g.click('i3'));
    assert.ok(g.click('i0')); assert.ok(g.click('i1')); assert.ok(g.click('i2'));
    assert.equal(g.data.wave, 2);
    assert.ok(g.selectable.some(item => item.instanceId === 'i3'));
    const recovered = new Game(g.config, g.level.levelId, g.data.sessionId, g.snapshot());
    assert.deepEqual(recovered.selectable, g.selectable);
}
{
    const g = prepare(['TOMATO','TOMATO','TOMATO'], [['MECH_031',{}]]);
    assert.ok(!g.click('i1'));
    assert.ok(g.selectSection(1)); assert.ok(g.click('i1'));
    assert.ok(g.selectSection(0)); assert.ok(g.click('i0'));
}
{
    const g = prepare(['TOMATO','TOMATO','TOMATO'], [['MECH_033',{}]]);
    assert.ok(g.click('i0')); assert.ok(g.click('i1')); assert.ok(g.click('i2'));
    assert.equal(g.data.matchCount, 1);
}
{
    const g = prepare(['LETTUCE'], [
        ['MECH_003',{}], ['MECH_038',{}], ['MECH_040',{ initialIngredientIds: ['ING_BREAD','ING_TOMATO'] }],
    ]);
    assert.equal(g.data.tray.length, 2);
    assert.ok(g.click('i0'));
    const candidate = g.candidates().find(c => c.recipeId === 'RECIPE_N001');
    assert.ok(g.craft(candidate));
    const queue = new EffectQueue(g);
    queue.enqueue('E_SCORE', 'ON_CRAFT', 'source1', undefined, 2);
    queue.enqueue('E_SCORE', 'ON_CRAFT', 'source2', undefined, 2);
    assert.ok(queue.drain());
    assert.equal(g.data.score, 100 + 250 * 2 + 100);
}
assert.throws(() => prepare(['TOMATO'], [['MECH_006',{}]]), /关卡机制/);
console.log('Extended mechanism fixtures passed: freeze, station, state goal, box, timer, conveyor, lock, wave, zone, preload, chain bonus.');


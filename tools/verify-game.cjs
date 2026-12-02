const assert = require('node:assert/strict');
const fs = require('node:fs');
const { Config, LEGACY_TABLES } = require('../temp/domain/Config');
const { Game } = require('../temp/domain/Game');

const tables = Object.fromEntries(LEGACY_TABLES.map(name => [name,
    JSON.parse(fs.readFileSync('assets/resources/config/' + name + '.json', 'utf8'))]));
const config = new Config(tables, true);
const qa = (name) => JSON.parse(fs.readFileSync('config/luban/json/QA/' + name + '.json', 'utf8'));
const witness = qa('LevelWitness_关卡路径');
let actions = 0;
for (const level of config.levels) {
    const g = new Game(config, level.levelId, level.levelId);
    const aliases = new Map();
    for (const step of witness.filter(row => row.levelId === level.levelId)) {
        const [recipeId, ids] = step.target.split("|");
        const candidate = ids && g.candidates().find(row => row.recipeId === recipeId && JSON.stringify([...row.instanceIds].sort()) === JSON.stringify(JSON.parse(ids).map(id => aliases.get(id) ?? id).sort()));
        const pass = step.action === 'CLICK' ? g.click(step.target) : !!candidate && g.craft(candidate);
        assert.ok(pass, JSON.stringify({ level: level.levelId, step, state: g.data.state,
            fail: g.data.failReason, tray: g.data.tray.map(item => item.configId),
            candidates: g.candidates().map(row => row.recipeId) }));
        assert.equal(g.data.tray.length, step.trayAfter, level.levelId + ' step ' + step.stepIndex);
        const output = g.events.find(event => event.type === "CraftResolved")?.items[0];
        if (output) aliases.set(level.levelId + "_D" + String(step.stepIndex).padStart(3, "0"), output.instanceId);
        assert.equal(g.data.chainId, step.chainId);
        actions++;
    }
    assert.equal(g.data.state, 'WIN', level.levelId);
    const restored = new Game(config, level.levelId, level.levelId, g.snapshot());
    assert.deepEqual(restored.snapshot(), g.snapshot());
}
console.log('Level witnesses: ' + config.levels.length + ' levels, ' + actions + ' actions passed.');




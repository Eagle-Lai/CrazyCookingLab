const assert = require('node:assert/strict');
const fs = require('node:fs');
const { Config, LEGACY_TABLES } = require('../temp/domain/Config');
const { Recipes } = require('../temp/domain/Recipes');
const config = new Config(Object.fromEntries(LEGACY_TABLES.map(name => [name,
    JSON.parse(fs.readFileSync('assets/resources/config/' + name + '.json', 'utf8'))])), true);
const recipes = new Recipes(config);
const base = Array.from(config.items.values()).filter(item => item.enabled !== false && item.itemType === 'INGREDIENT');
const pairs = new Set(config.interactions.map(row => [row.sourceId, row.targetId].sort().join('+')));
const exact = candidates => candidates.some(c => c.kind === 'EXACT');
const alternative = candidates => candidates.some(c => c.kind === 'ALTERNATIVE');
const expected = JSON.parse(fs.readFileSync('config/luban/json/QA/CoverageStats_覆盖统计.json', 'utf8'));
const counts = {};
const path = [];

function classify() {
    const items = path.map((item, i) => ({ configId: item.id, instanceId: 'i' + i, stateIds: item.defaultStates }));
    if (recipes.triple(items).length) return 'TRIPLE';
    const candidates = recipes.scan(items, 0);
    if (candidates.length) {
        const open = candidates.filter(c => !config.recipes.get(c.recipeId).isHidden);
        if (!open.length) return 'HIDDEN';
        if (exact(open)) return 'EXACT';
        if (alternative(open)) return 'ALTERNATIVE';
        return 'ATTRIBUTE';
    }
    return path.some((a, i) => path.slice(i + 1).some(b => pairs.has([a.id, b.id].sort().join('+')))) ?
        'INTERACTION_ONLY' : 'NO_RECIPE';
}

function visit(start, total) {
    if (path.length === total) {
        const key = total + '/' + classify();
        counts[key] = (counts[key] ?? 0) + 1;
        return;
    }
    for (let i = start; i < base.length; i++) {
        path.push(base[i]);
        visit(i, total);
        path.pop();
    }
}
for (let size = 2; size <= 4; size++) {
    visit(0, size);
    const slice = expected.filter(row => row.inputCount === size);
    for (const row of slice) {
        const key = size + '/' + row.resultClass;
        assert.equal(counts[key] ?? 0, row.generatedCount, key);
    }
    console.log('All ' + slice.reduce((total, row) => total + row.generatedCount, 0) + ' combinations of size ' + size + ' matched.');
}


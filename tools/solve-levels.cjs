const assert = require('node:assert/strict');
const fs = require('node:fs');
const { Config, LEGACY_TABLES } = require('../temp/domain/Config');
const { Game } = require('../temp/domain/Game');
const config = new Config(Object.fromEntries(LEGACY_TABLES.map(name => [name,
    JSON.parse(fs.readFileSync('assets/resources/config/' + name + '.json', 'utf8'))])), true);

// Search the released prototype levels without the workbook witness or temporary rescue stocks.
function solve(level) {
    const session = 'solver';
    const visited = new Set();
    const initial = new Game(config, level.levelId, session);
    function dfs(game, path) {
        if (game.data.state === 'WIN') return path;
        if (!game.open) return null;
        const s = game.data;
        const key = JSON.stringify([
            game.remainingBoard.map(item => [item.instanceId, item.stateIds, item.freeze, item.guard, item.locked]),
            s.tray.map(item => [item.configId, item.stateIds]), s.moves, s.progress, s.chainRecipes,
            s.effectUses, s.anchor?.instanceId, s.eventNumber,
        ]);
        if (visited.has(key)) return null;
        visited.add(key);
        if (visited.size > 50000) throw Error('Search limit reached for ' + level.levelId);
        const goals = game.objectives.filter(goal => s.progress[goal.objectiveId] < goal.count);
        const craftMoves = game.candidates().map(candidate => {
            const r = config.recipes.get(candidate.recipeId);
            const directly = goals.some(goal => goal.targetId === r.outputDishId);
            const base = config.item(r.outputDishId).canBeRecipeInput;
            return [directly ? 100 : base ? 75 : 1, 'CRAFT', candidate.id];
        });
        const clickMoves = game.selectable.map(item => {
            const need = goals.some(goal => goal.targetId === item.configId);
            const kind = s.tray.filter(row => row.configId === item.configId).length;
            return [50 + Number(need) * 10 + kind, 'CLICK', item.instanceId];
        });
        const actions = [...craftMoves, ...clickMoves].sort((a, b) => b[0] - a[0]);
        for (const [, action, target] of actions) {
            const next = new Game(config, level.levelId, session, s);
            const ok = action === 'CLICK' ? next.click(target) : next.craft(next.candidates().find(row => row.id === target));
            if (!ok) continue;
            const result = dfs(next, [...path, { action, target }]);
            if (result) return result;
        }
        return null;
    }
    return { path: dfs(initial, []), visited: visited.size };
}

let explored = 0;
for (const level of config.levels) {
    const result = solve(level);
    assert.ok(result.path, level.levelId);
    explored += result.visited;
}
console.log('Independent DFS solved ' + config.levels.length + ' levels (' + explored + ' states).');


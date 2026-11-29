// Replay the editable witnesses against the same domain classes used by Creator.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Config, TABLES } = require('../temp/domain/Config');
const { Game } = require('../temp/domain/Game');
const { Progress } = require('../temp/domain/Progress');
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const staging = process.argv[2];
const raw = staging ? read(path.join(staging, 'data.json')) : {};
function table(name, group = 'run') {
    if (staging) return raw[name];
    const folder = group === 'run' ? 'assets/resources/config' : 'config/luban/json/QA';
    return read(path.join(folder, name + '.json'));
}
const config = new Config(Object.fromEntries(TABLES.map(name => [name, table(name)])));
const plans = staging ? read(path.join(staging, 'plans.json')) : null;
const witness = staging ? [] : table('LevelWitness', 'qa');
const checks = staging ? [] : table('LevelCheck', 'qa');
const byName = new Map([...config.items.values()].map(item => [item.name, item]));
const groupGoals = table('EventGoal');
const progress = new Progress({ getItem() { return null; }, setItem() {} }, config);
function replay(level, steps, generate) {
    const id = level.levelId;
    const game = new Game(config, id, id);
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
        else assert.deepEqual(record, step);
    }
    assert.equal(game.data.state, 'WIN', id);
    assert.ok(Object.values(game.data.toolUses).every(n => n === 0));
    assert.ok(game.data.moves <= (level.moveLimit || Infinity) + game.data.extraMoves);
    if (level.requireBoardEmpty) assert.equal(game.remainingBoard.length, 0);
    const goal = groupGoals.find(g => g.levelId === id);
    if (goal) assert.ok(groups >= goal.groups, id + ' MatchResolved');
    if (id === 'DARK_03') assert.equal(freezing, 1);
    const result = {levelId:id,clicks,peakTray:game.data.peak,capacity:game.data.capacity,
        objectives:game.objectives.length + Number(!!goal),maxChainCraft,status:'PASS',
        detail:`域逻辑WIN；${groups}组三同；${game.data.moves-game.data.extraMoves}步，0道具，${progress.stars(game)}星。含新合同的关卡另按实际事件验收。`};
    if (generate) checks.push(result);
    else assert.deepEqual(result, checks.find(r=>r.levelId===id));
    return game;
}
for (const level of config.levels) replay(level, staging ? plans[level.levelId] : witness.filter(r => r.levelId === level.levelId), !!staging);
assert.equal(config.levels.length,104);
assert.equal(checks.length,104);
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
assert.ok(first.collectStroke(seeds.slice(3,6),first.data.revision));
for(const i of [0,1,7]) assert.ok(first.click(seeds[i]));
assert.equal(first.data.state,'WIN');
assert.equal(first.data.matchCount,2);
assert.equal(first.data.peak,4);
assert.equal(checks.find(r=>r.levelId==='LEVEL_001').peakTray,4);
assert.equal(progress.stars(first),3);
const shared=new Game(config,'LEVEL_034','shared');
// Hold the two portions of sauce/starch before using the sixth slot for the scored fish.
for(const n of ['鲤鱼','淀粉','糖醋汁','淀粉','糖醋汁','花刀鳜鱼']){
    const item=shared.selectable.find(x=>x.configId===byName.get(n).id);
    assert.ok(item && shared.click(item.instanceId),n);
}
assert.equal(shared.data.peak,6);
craftName(shared,'松鼠鳜鱼');craftName(shared,'糖醋鲤鱼');
assert.equal(shared.data.state,'WIN');
// Reference ledger for the unimplemented collection/reward interface, fed by real craft events.
const lab=new Game(config,null,'yan');
const discovered=new Set(), granted=new Set(), completed=new Set();
const grant = id => {
    const l=config.levelIndex.get(id);
    assert.ok(!l.openAfter || completed.has(l.openAfter));
    completed.add(id);
    if (l.rewardJournalId) granted.add(l.rewardJournalId);
};
for(let round=0;round<2;round++){
    lab.clearLab();
    const tray=[lab.data.tray.length];
    for(const n of ['猪瘦肉','地瓜粉']) assert.ok(lab.addIngredient(byName.get(n).id));
    tray.push(lab.data.tray.length);
    assert.equal(lab.addIngredient(byName.get('手打燕皮').id),false);
    craftName(lab,'手打燕皮');tray.push(lab.data.tray.length);
    function record() {
        const e=lab.events.find(e=>e.type==='CraftResolved');
        const item=config.item(e.items[0].configId);
        if(item.collection==='FORMAL') discovered.add(item.id);
    }
    record();assert.equal(discovered.size,round);
    for(const n of ['鲜肉馅','清汤']) assert.ok(lab.addIngredient(byName.get(n).id));
    tray.push(lab.data.tray.length);craftName(lab,'福州肉燕');record();tray.push(lab.data.tray.length);
    assert.deepEqual(tray,[0,2,1,3,1]);assert.equal(discovered.size,1);
}
assert.equal(granted.size,0);
assert.throws(()=>grant('RT_XIANG_1_04'));
grant('LEVEL_001');
grant('RT_XIANG_1_04');
assert.ok(!completed.has('RT_XIANG_1_01') && granted.size===1);
for(let i=2;i<=32;i++) grant('LEVEL_'+String(i).padStart(3,'0'));
const count=granted.size;
grant('LEVEL_032');assert.equal(granted.size,count);
assert.ok(granted.has(table('Journal').find(j=>j.dishId===byName.get('福州肉燕').id).id));
grant('RT_XIANG_1_04');
assert.equal(granted.size,count);
assert.equal(discovered.size,1);
lab.clearLab();
for (const n of ['蒜瓣','糖霜']) assert.ok(lab.addIngredient(byName.get(n).id));
craftName(lab,'糖霜蒜山');assert.equal(config.item(lab.data.tray[0].configId).collection,'DARK');
if(staging) fs.writeFileSync(path.join(staging,'replay.json'),JSON.stringify({LevelWitness:witness,LevelCheck:checks}));
console.log(`104 domain replays, ${witness.length} actions. Two opening orders, full-tray fish, tea freeze, two-confirm lab and independent reward reference ledger passed.`);


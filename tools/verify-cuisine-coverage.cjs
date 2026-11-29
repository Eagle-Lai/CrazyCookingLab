const fs = require('node:fs');
const assert = require('node:assert/strict');
const { Config, TABLES } = require('../temp/domain/Config');
const { Recipes } = require('../temp/domain/Recipes');
const read = path => JSON.parse(fs.readFileSync(path,'utf8'));
const config = new Config(Object.fromEntries(TABLES.map(name=>[name,read('assets/resources/config/'+name+'.json')])));
const recipes = new Recipes(config);
const index = new Map();
for(const row of read('config/luban/json/QA/CandidateIndex.json')){
    const bucket=index.get(row.inputKey) || [];
    bucket.push(row.recipeId);
    index.set(row.inputKey,bucket);
}
function compare(ids){
    const expected=[];
    for(let mask=1;mask<2**ids.length;mask++){
        const selected=ids.map((id,i)=>({id,i})).filter(x=>mask & (1<<x.i));
        for(const recipe of index.get(selected.map(x=>x.id).sort().join('+'))||[]){
            expected.push(recipe+'@'+selected.map(x=>x.i).join(','));
        }
    }
    const items=ids.map((id,i)=>({configId:id,instanceId:String(i),sequence:i,stateIds:config.item(id).defaultStates}));
    const actual=recipes.scan(items,0).map(c=>c.recipeId+'@'+c.instanceIds.join(','));
    assert.deepEqual(actual.sort(),expected.sort(),ids.join('+'));
}
let enumerated=0;
for(const r of read('config/luban/json/QA/CoverageSummary.json')){
    let n=0;
    function visit(ids,start){
        if(ids.length===r.size){compare(ids);n++;return;}
        for(let i=start;i<r.samplePool.length;i++) visit([...ids,r.samplePool[i]],i);
    }
    visit([],0);
    assert.equal(n,r.sampleCount);
    enumerated+=n;
}
for(const recipe of config.recipes.values()) compare(recipe.exampleInputIds);
console.log(`Exact-key index checked against Recipes.scan for all ${config.recipes.size} recipes and ${enumerated} small-pool multisets including subset and repeated-instance candidates.`);


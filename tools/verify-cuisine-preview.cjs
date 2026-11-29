// Probe the running Creator preview of this project with an isolated browser profile.
const fs = require('node:fs');
const assert = require('node:assert/strict');
const {chromium} = require(process.env.COOKING_PLAYWRIGHT || 'playwright');
const path = require('node:path');
const base = 'assets/resources/config';
const tables = Object.fromEntries(fs.readdirSync(base).filter(n=>n.endsWith('.json')).map(n=>[
    path.basename(n,'.json'),JSON.parse(fs.readFileSync(path.join(base,n),'utf8'))]));
const keys = [...new Set(['Ingredient','Dish','Tool'].flatMap(name=>tables[name].map(r=>r.iconKey)))];
(async()=>{
    const browser=await chromium.launch({executablePath:process.env.COOKING_BROWSER || undefined,
        args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
    try {
        const page=await browser.newPage();
        await page.goto(process.argv[2] || 'http://localhost:7456/');
        await page.waitForFunction(()=>Boolean(window.cc?.director?.getScene()));
        const result=await page.evaluate(async({names,keys})=>{
            const app=cc.director.getScene().getChildByName('Canvas')?.getComponent('LabApp');
            const bundle = name => new Promise((ok,fail)=>cc.assetManager.loadBundle(name,(err,b)=>err?fail(err):ok(b)));
            const load = (b,p,type)=>new Promise((ok,fail)=>b.load(p,type,(err,res)=>err?fail(err):ok(res)));
            const tables={};
            for(const n of names) tables[n]=(await load(cc.resources,'config/'+n,cc.JsonAsset)).json;
            for(const key of keys){
                let frame;
                if(app?.kit) frame=await app.kit.frame(key);
                else {
                    const [group,name]=key.split('/');
                    const bn=group==='food'?'food-art':group==='dish'?'dish-art':null;
                    frame=await load(bn?await bundle(bn):cc.resources,(bn?name:'art/'+key)+'/spriteFrame',cc.SpriteFrame);
                }
                if(!(frame instanceof cc.SpriteFrame)) throw Error(key);
            }
            return {tables,via:app?.kit?'Kit.frame':'cc.AssetManager'};
        },{names:Object.keys(tables),keys});
        assert.deepEqual(result.tables,tables);
        console.log(`Creator preview: ${Object.keys(tables).length} JsonAssets identical to disk; ${keys.length} current sprite frames loaded via ${result.via}. No staged master considered imported.`);
    } finally { await browser.close(); }
})().catch(err=>{console.error(err);process.exitCode=1;});


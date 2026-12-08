const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const root = 'output/八大菜系_明亮日光美术资源_V1.1';
const read = name => JSON.parse(fs.readFileSync(name, 'utf8'));
const art = new Map(read('assets/resources/config/Art.json').map(row => [row.artId, row]));
const sources = read('config/luban/json/DOC/ArtSource.json');
function* files(dir) {
    for(const entry of fs.readdirSync(dir,{withFileTypes:true})) {
        const file=path.join(dir,entry.name);
        if(entry.isDirectory()) yield* files(file);
        else if(file.endsWith('.png')) yield file;
    }
}
function location(key) {
    const [group,name]=key.split('/');
    const bundle=group==='food'?'food-art':group==='dish'?'dish-art':'resources';
    const local=bundle==='resources'?'art/'+key:name;
    const dir=bundle==='resources'?'assets/resources':'assets/bundles/'+bundle;
    return {bundle,loadKey:local+'/spriteFrame',file:dir+'/'+local+'.png'};
}
function frame(file){
    const meta=read(file+'.meta');
    assert.ok(meta.imported && Object.values(meta.subMetas).some(m=>m.importer==='sprite-frame' && m.name==='spriteFrame'),file);
    return Object.values(meta.subMetas).find(m=>m.importer==='sprite-frame').userData;
}
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const imported = new Map();
for(const file of files('assets')) imported.set(sha(fs.readFileSync(file)),file);
const paths=new Set();
const specs=new Map([['挑战料理',[384,256,'RGB']],['成品',[1024,1024,'RGBA']],['原料与备料',[1024,1024,'RGBA']],['研究所试作',[1024,1024,'RGBA']],['工艺',[1200,900,'RGB']],['背景/界面',[750,1624,'RGB']],['背景/地方路线',[1536,1024,'RGB']]]);
const count={};
for(const a of sources){
    const category=a.category.startsWith('背景/')?a.category:a.category.split('/')[0];
    const spec=category==='图鉴'?(a.sourcePath.endsWith('/工艺手记底页.png')?[1200,900,'RGB']:[1024,1024,'RGBA']):specs.get(category);
    assert.deepEqual([a.width,a.height,a.colorMode],spec,a.sourcePath);
    const data=fs.readFileSync(path.join(root,a.sourcePath));
    assert.ok(data.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')),a.sourcePath);
    assert.deepEqual([data.readUInt32BE(16),data.readUInt32BE(20),({2:'RGB',6:'RGBA'})[data[25]]],spec,a.sourcePath);
    assert.equal(sha(data),a.sha256,a.sourcePath);
    assert.ok(!paths.has(a.sourcePath),a.sourcePath);
    paths.add(a.sourcePath);
    const record=art.get(a.artId);
    const loc=location(record.plannedKey);
    assert.equal(record.bundle,loc.bundle);
    assert.equal(record.loadKey,loc.loadKey);
    assert.equal(a.targetPath,loc.file);
    if(a.importStatus==='待导入'){
        assert.equal(record.liveKey,null);
        assert.ok(!fs.existsSync(a.targetPath),a.targetPath+' 已落盘，须重新核对导入');
        assert.ok(!imported.has(a.sha256),'已存在相同源文件 '+imported.get(a.sha256));
    }else{
        assert.equal(record.liveKey,record.plannedKey);
        const live=location(record.liveKey);
        assert.equal(live.file,a.targetPath);
        assert.ok(fs.existsSync(live.file),live.file);
        const target = fs.readFileSync(live.file);
        assert.ok(target.length < data.length,live.file);
        assert.ok(target.subarray(0,8).equals(data.subarray(0,8)),live.file);
        const width = target.readUInt32BE(16), height = target.readUInt32BE(20);
        assert.ok(width > 0 && height > 0 && Math.abs(width / height - a.width / a.height) < .01,live.file);
        assert.equal(target[25],3,live.file + ' should be an indexed PNG');
        if (a.colorMode === 'RGBA') assert.ok(target.includes(Buffer.from('tRNS')),live.file + ' lost its alpha channel');
        const sprite=frame(live.file);
        assert.deepEqual([sprite.rawWidth,sprite.rawHeight],[width,height],live.file);
        assert.match(a.loadTest,/Web Mobile SpriteFrame 实测通过/u);
    }
    count[category]=(count[category]||0)+1;
}
const disk=[...files(root)].map(f=>path.relative(root,f).split(path.sep).join('/'));
assert.deepEqual(disk.sort(),[...paths].sort());
assert.deepEqual(count,{'挑战料理':83,'成品':160,'原料与备料':353,'工艺':24,'研究所试作':6,'图鉴':7,'背景/界面':4,'背景/地方路线':16});
for(const bundle of ['food-art','dish-art']){
    const meta=read('assets/bundles/'+bundle+'.meta');
    assert.ok(meta.userData.isBundle && meta.userData.bundleName===bundle);
}
const keys=new Set(['Ingredient','Dish','Tool'].flatMap(name=>read('assets/resources/config/'+name+'.json').map(row=>row.iconKey)));
for(const key of keys) frame(location(key).file);
console.log(`${sources.length} source hashes, PNG renditions, live keys and imported SpriteFrames; ${keys.size} legacy keys checked.`);


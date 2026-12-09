const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(process.argv[2] ?? path.join(__dirname, '..', 'build', 'wechatgame'));
const config = JSON.parse(fs.readFileSync(path.join(root, 'game.json'), 'utf8'));
const size = file => fs.statSync(file).isDirectory() ?
    fs.readdirSync(file).reduce((total, name) => total + size(path.join(file, name)), 0) :
    fs.statSync(file).size;
const subpackages = new Map();
for (const entry of config.subpackages ?? config.subPackages ?? []) {
    const dir = path.resolve(root, entry.root);
    assert.ok(dir.startsWith(root + path.sep) && fs.existsSync(dir), entry.root);
    assert.ok(!subpackages.has(entry.name), '重复分包 ' + entry.name);
    subpackages.set(entry.name, size(dir));
}
for (const bundle of ['resources', 'food-art', 'dish-art'])
    assert.ok(subpackages.has(bundle), '缺少本地分包 ' + bundle);
assert.equal(config.deviceOrientation, 'portrait');
const { splashScreen } = JSON.parse(fs.readFileSync(path.join(root, 'src/settings.json'), 'utf8'));
assert.equal(splashScreen.logo.type, 'none', '微信启动画面启用了标识');
assert.equal(splashScreen.watermarkLocation, 'none', '微信启动画面启用了引擎水印');
const firstScreen = fs.readFileSync(path.join(root, 'first-screen.js'), 'utf8');
assert.doesNotMatch(firstScreen, /(?:logo|slogan)\.png/i, '微信加载页仍引用默认引擎标识');
const coverName = firstScreen.match(/\bcoverPath\s*=\s*['"]([^'"]+)['"]/)?.[1];
assert.ok(coverName, '微信首屏未使用游戏加载模板');
assert.ok(fs.readFileSync(path.join(root, coverName)).equals(
    fs.readFileSync(path.join(__dirname, '../build-templates/wechatgame/wechat-loading.jpg'))), '微信首屏未打入游戏加载页封面');
const total = size(root);
const main = total - [...subpackages.values()].reduce((sum, bytes) => sum + bytes, 0);
console.log(JSON.stringify({ total, main, subpackages: Object.fromEntries(subpackages) }, null, 2));
assert.ok(main <= 4_000_000, '主包超过 4 MB');
// WeChat on HarmonyOS can expose a non-extensible console without assert().
// The unused DragonBones runtime installs a fallback while importing cc.
const engineDir = path.join(root, 'cocos-js');
for (const file of fs.readdirSync(engineDir).filter(name => name.endsWith('.js'))) {
    const engine = fs.readFileSync(path.join(engineDir, file), 'utf8');
    assert.doesNotMatch(engine, /console\.assert\s*\|\|\s*\(\s*console\.assert\s*=/,
        file + ' 在引擎导入阶段修改宿主 console.assert，会阻断鸿蒙真机启动');
}
assert.ok(total <= 30_000_000, '完整包超过 30 MB');
if (process.argv.includes('--record')) {
    const baseline = path.join(__dirname, '../temp/wechat-package-sizes.json');
    const current = { total, mainPackage: main, ...Object.fromEntries(subpackages) };
    if (fs.existsSync(baseline)) {
        const previous = JSON.parse(fs.readFileSync(baseline, 'utf8'));
        console.log('较上次成功构建的字节变化', Object.fromEntries(
            Object.entries(current).map(([name, bytes]) => [name, bytes - (previous[name] ?? 0)])));
    }
    fs.writeFileSync(baseline, JSON.stringify(current));
}

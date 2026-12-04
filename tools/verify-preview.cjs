const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { chromium } = require(process.env.COOKING_PLAYWRIGHT || 'playwright');
const project = path.resolve(__dirname, '..');
const { serveBuild } = require('./serve-web-build.cjs');

async function startEngine(page, route) {
    await page.waitForFunction(() => !!window.System);
    await page.evaluate(async () => {
        window.cc = await System.import('cc');
        window.cookingApp = () => cc.director.getScene()?.getChildByName('Canvas')?.getComponent('LabApp');
    });
    await page.waitForFunction(route => window.cookingApp()?.page?.id === route, route, { timeout: 90000 });
}

async function position(page, value, type = 'button') {
    const point = await page.evaluate(([value, type]) => {
        const app = cookingApp();
        function find(node) {
            if (!node.activeInHierarchy) return null;
            for (const child of [...node.children].reverse()) {
                const match = find(child);
                if (match) return match;
            }
            if (type === 'tile') return node.name.endsWith(' ' + value) &&
                (node.name.startsWith('FoodTile ') || node.name.startsWith('UI12 ')) ? node : null;
            if (type === 'label') return node.getComponent(cc.Label)?.string === value ? node.parent : null;
            return node.getChildByName('Caption')?.getComponent(cc.Label)?.string === value &&
                node.getComponent(cc.Button)?.interactable ? node : null;
        }
        const node = type === 'path' ? (value.startsWith('@') ? app.kit.root.getChildByPath(value.slice(1)) : app.screen.at(value)) : find(app.kit.root);
        if (!node) throw new Error('No matching clickable node: ' + value);
        const transform = node.getComponent(cc.UITransform);
        const view = transform.convertToWorldSpaceAR(new cc.Vec3(transform.width / 2, -transform.height / 2, 0));
        const screen = app.node.getComponent(cc.Canvas).cameraComponent.worldToScreen(view);
        const canvas = document.querySelector('canvas');
        const rect = canvas.getBoundingClientRect();
        return [rect.left + screen.x * rect.width / canvas.width,
            rect.top + rect.height - screen.y * rect.height / canvas.height];
    }, [value, type]);
    assert.ok(point[0] >= 0 && point[1] >= 0 && point[0] < page.viewportSize().width && point[1] < page.viewportSize().height,
        value + ' outside viewport');
    return point;
}
async function click(page, value, type = 'button') {
    const [x,y] = await position(page, value, type);
    await page.touchscreen.tap(x,y);
}
async function stroke(page, ids) {
    const points = await Promise.all(ids.map(id => position(page, id, 'tile')));
    const last = points.at(-1), previous = points.at(-2);
    // Approach the raised top card via its exposed upper edge, away from the lower card's visible corner.
    const travel = [ ...points.slice(0, -1), [previous[0],previous[1]-36], [last[0],previous[1]-36], last ];
    const cdp = await page.context().newCDPSession(page);
    try {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x:travel[0][0], y:travel[0][1] }] });
        for (let step = 1; step < travel.length; step++) {
            const a = travel[step-1], b = travel[step];
            for(let i=1;i<=8;i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints:
                [{ x:a[0]+(b[0]-a[0])*i/8, y:a[1]+(b[1]-a[1])*i/8 }] });
        }
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } finally { await cdp.detach(); }
}


const state = page => page.evaluate(() => {
    const app = cookingApp(), g = app.session, profile = app.progress.profile;
    return { route: app.page.id, key: app.page.key, mode: app.page.mode, sheets: app.sheets.map(sheet => sheet.id),
        level: g?.level?.levelId, tray: g?.data.tray.map(item => item.configId), moves: g?.data.moves,
        groups: g?.data.matchCount, state: g?.data.state, active: profile.active?.levelId,
        discovered: profile.discoveredDishIds, rewards: Object.keys(profile.journalRewards),
        solved: Object.keys(profile.completedLevels) };
});

async function screenshot(page, name) {
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await page.screenshot({ path: path.join(project, 'temp', 'preview-v11-' + name + '.png') });
}

async function imageReady(page, assetPath, expected) {
    await page.waitForFunction(async ([assetPath, expected]) => {
        const app = cookingApp();
        const node = assetPath.startsWith('@') ? app.kit.root.getChildByPath(assetPath.slice(1)) : app.screen.at(assetPath);
        const frame = await app.kit.frame(expected);
        return frame && node?.getComponent(cc.Sprite)?.spriteFrame === frame;
    }, [assetPath, expected]);
}

const homeControls = 'SafeArea/Controls/';
const read = filename => JSON.parse(fs.readFileSync(path.join(project, filename), 'utf8'));
const config = name => read('assets/resources/config/' + name + '.json');
const witnesses = read('config/luban/json/QA/LevelWitness.json');
const art = new Map(config('Art').map(row => [row.artId, row.liveKey]));
const dishArt = id => art.get(config('Dish').find(row => row.id === id).artId);
const bgArt = id => art.get(config('Backdrop').find(row => row.id === id).artId);

async function clickBoard(page, id) { await click(page, id, 'tile'); }
async function pathClick(page, p) { await click(page, p, 'path'); }
async function offer(page) { await pathClick(page, 'Offer'); }
async function applyCraft(page) {
    const { sheets } = await state(page);
    if (!sheets.length) await offer(page);
    const top = (await state(page)).sheets.at(-1);
    assert.ok(['UI08','UI09'].includes(top), 'candidate popup ' + top);
    await pathClick(page, '@' + top + '/Sheet/Confirm');
}
async function playClickWitness(page, levelId, clearDiscovery = true) {
    for (const row of witnesses.filter(row => row.levelId === levelId)) {
        if (row.action === 'CLICK') await clickBoard(page, row.target);
        else if (row.action === 'CRAFT') {
            await applyCraft(page);
            if (clearDiscovery && (await state(page)).sheets.includes('UI10')) await click(page, '继续实验');
        } else assert.fail('expected a point-only witness');
    }
}
async function hold(page, tile) {
    const [x,y] = await position(page, tile, 'tile');
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{x,y}] });
    await new Promise(resolve => setTimeout(resolve, 500));
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
}

async function run() {
    const { address, close } = await serveBuild();
    const browser = await chromium.launch({ executablePath: process.env.COOKING_BROWSER || undefined,
        args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
    const errors = [];
    async function open(width, height, route = 'UI02', wx = false) {
        const page = await browser.newPage({ viewport: { width, height }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
        if (wx) await page.addInitScript(({width,height}) => {
            window.wx = {
                getWindowInfo: () => ({ screenWidth: width, screenHeight: height, safeArea: {top:55,bottom:height-34} }),
                getMenuButtonBoundingClientRect: () => ({ left: width-96,right:width-8,top:59,bottom:91 }),
            };
        }, {width,height});
        page.on('pageerror', error => errors.push(error.stack ?? error.message));
        page.on('console', message => { if (message.type() === 'error') console.error(message.text()); });
        await page.goto(address);
        await startEngine(page, route);
        return page;
    }
    try {
        let page = await open(375, 812);
        await imageReady(page, 'Backdrop/Artwork', 'homeSignature');
        await screenshot(page, 'home');
        await pathClick(page, homeControls + 'Modes');
        assert.equal((await state(page)).route, 'UI03');
        await screenshot(page, 'modes');
        await pathClick(page, 'Local/Enter');
        assert.equal((await state(page)).mode, 'LOCAL');
        await click(page, '长沙街口与常德粉铺', 'label');
        assert.equal((await state(page)).key, 'RT_XIANG_1');
        await click(page, '第 4 桌', 'label');
        assert.equal((await state(page)).key, 'RT_XIANG_1_04');
        await click(page, '开始实验');
        assert.equal((await state(page)).level, 'RT_XIANG_1_04');
        assert.deepEqual((await state(page)).solved, []);
        await page.close();
        page = await open(375, 812);
        assert.equal(await page.evaluate(() => cookingApp().progress.isUnlocked('LEVEL_002')), false);
        await pathClick(page, homeControls + 'Campaign/Enter');
        assert.equal((await state(page)).key, 'LEVEL_001');
        await click(page, '开始实验');
        await click(page, '我知道了');
        await imageReady(page, '', bgArt('VIEW_0D24A0F235'));
        const greenPepper = config('Ingredient').find(row => row.name === '鲜青椒');
        await imageReady(page, 'Board/Tiles/FoodTile LEVEL_001_I001/Artwork', art.get(greenPepper.artId));
        await screenshot(page, 'opening-board');
        await hold(page, 'LEVEL_001_I003');
        assert.deepEqual((await state(page)).sheets, ['UI30']);
        assert.equal((await state(page)).moves, 0);
        await click(page, '我知道了');
        await stroke(page, ['LEVEL_001_I001', 'LEVEL_001_I002', 'LEVEL_001_I003']);
        assert.equal((await state(page)).groups, 1, JSON.stringify(await state(page)));
        assert.equal((await state(page)).moves, 3);
        await clickBoard(page, 'LEVEL_001_I007');
        await stroke(page, ['LEVEL_001_I004', 'LEVEL_001_I005', 'LEVEL_001_I006']);
        assert.equal((await state(page)).groups, 2);
        await clickBoard(page, 'LEVEL_001_I008');
        await page.evaluate(() => {
            const original = Storage.prototype.setItem;
            Storage.prototype.setItem = function(key, value) {
                if (key === 'crazy-cooking.profile.v1.1') {
                    Storage.prototype.setItem = original;
                    throw Error('test disk write failure');
                }
                return original.call(this, key, value);
            };
        });
        await applyCraft(page);
        assert.equal((await state(page)).route, 'UI29');
        assert.deepEqual((await state(page)).discovered, []);
        await click(page, '重试');
        assert.deepEqual((await state(page)).sheets, ['UI10']);
        await screenshot(page, 'first-craft');
        await click(page, '继续实验');
        const first = await state(page);
        assert.equal(first.route, 'UI16');
        assert.equal(first.groups, 2);
        assert.deepEqual(first.solved, ['LEVEL_001']);
        assert.deepEqual(first.discovered, ['DISH_XIANG_01']);
        assert.equal(await page.evaluate(() => cookingApp().screen.at('Next/Caption').getComponent(cc.Label).string),
            '下一关 · 鱼头上桌');
        await screenshot(page, 'opening-win');
        await click(page, '查看地方路线');
        assert.equal((await state(page)).key, 'RT_XIANG_1');
        await screenshot(page, 'four-tables');
        await click(page, '第 4 桌', 'label');
        assert.equal((await state(page)).key, 'RT_XIANG_1_04');
        await click(page, '开始实验');
        await playClickWitness(page, 'RT_XIANG_1_04');
        assert.deepEqual((await state(page)).rewards, ['J_DISH_XIANG_12']);
        await screenshot(page, 'commission-win');
        await pathClick(page, 'Replay');
        await playClickWitness(page, 'RT_XIANG_1_04');
        assert.deepEqual((await state(page)).rewards, ['J_DISH_XIANG_12']);
        await click(page, '返回路线 · 四桌任选');
        assert.equal((await state(page)).key, 'RT_XIANG_1');
        await page.reload();
        await startEngine(page, 'UI02');
        assert.deepEqual((await state(page)).solved, ['LEVEL_001','RT_XIANG_1_04']);
        assert.deepEqual((await state(page)).rewards, ['J_DISH_XIANG_12']);

        await click(page, '图鉴');
        await imageReady(page, 'Backdrop/Artwork', bgArt('VIEW_21BE5578E8'));
        assert.equal((await state(page)).route, 'UI18');
        await screenshot(page, 'album');
        await pathClick(page, 'SafeArea/Rare');
        await pathClick(page, 'SafeArea/Recipes/Viewport/Content/RecipeCard');
        assert.equal((await state(page)).route, 'UI20');
        await screenshot(page, 'journal-riddle');
        await click(page, '去试这道菜');
        assert.equal((await state(page)).route, 'UI14');
        await screenshot(page, 'free-lab');
        assert.equal(await page.evaluate(() => cookingApp().labFocus.size), 0);
        await pathClick(page, 'Menu');
        assert.equal((await state(page)).key, 'lab');
        await screenshot(page, 'lab-riddle');
        await click(page, '再给一点线索  ›', 'label');
        await click(page, '看完整备料  ›', 'label');
        await click(page, '返回实验');
        assert.ok(await page.evaluate(() => cookingApp().labFocus.size >= 2));
        await click(page, '‹'); await click(page, '确认');
        assert.equal((await state(page)).route, 'UI20');
        await click(page, '‹'); await click(page, '首页');

        await pathClick(page, homeControls + 'Dark/Enter');
        assert.equal((await state(page)).route, 'UI25');
        assert.deepEqual(await page.evaluate(() => cookingApp().screen.at('Levels/Viewport/Content').children.map(
            card => card.getChildByName('Status').getComponent(cc.Label).string)), ['可开始','可开始','可开始','可开始']);
        await screenshot(page, 'dark-orders');
        await click(page, '葱香茶雪', 'label');
        await click(page, '开始实验');
        for (const row of witnesses.filter(row => row.levelId === 'DARK_03').slice(0,3)) await clickBoard(page,row.target);
        await applyCraft(page);
        assert.deepEqual((await state(page)).sheets, ['UI10']);
        await imageReady(page, '@UI10/Display/Artwork', dishArt('LAB_05'));
        await click(page, '继续实验');
        await screenshot(page, 'tea-freeze');
        const frozenId = await page.evaluate(() => cookingApp().session.remainingBoard.find(item => item.freeze === 2)?.instanceId);
        assert.ok(frozenId);
        await page.reload();
        await startEngine(page, 'UI24');
        await click(page, '恢复实验');
        assert.equal((await state(page)).level, 'DARK_03');
        await clickBoard(page,'DARK_03_I004');
        assert.equal(await page.evaluate(id => cookingApp().session.remainingBoard.find(item => item.instanceId===id).freeze, frozenId),1);
        await clickBoard(page,'DARK_03_I005');
        assert.ok(await page.evaluate(id => cookingApp().session.remainingBoard.find(item => item.instanceId===id)
            .stateIds.includes('CHILLED'),frozenId));
        for (const id of ['DARK_03_I006','DARK_03_I007']) await clickBoard(page,id);
        assert.equal((await state(page)).route, 'UI16');
        assert.ok((await state(page)).solved.includes('DARK_03'));
        await page.close();
        console.log('375×812 touch: manual craft, swipe, long press, write failure retry, route first-win reward, hints, and freeze reload.');

        const small = await open(320, 680);
        await pathClick(small, homeControls + 'Settings');
        await pathClick(small, 'Preferences/reducedMotion');
        await pathClick(small, 'Preferences/highContrast');
        assert.ok(await small.evaluate(() => cookingApp().settings.highContrast && cookingApp().settings.reducedMotion));
        await click(small, '‹');
        await screenshot(small,'narrow-contrast-home');
        await pathClick(small, homeControls + 'Campaign/Enter');
        await click(small, '开始实验'); await click(small, '跳过');
        await screenshot(small,'narrow-contrast-board');
        await small.close();

        const tall = await open(393, 932, 'UI02', true);
        await screenshot(tall,'long-capsule-home');
        const fit = await tall.evaluate(() => {
            const app = cookingApp(), safe = app.screen.at('SafeArea');
            const local = app.screen.at('SafeArea/Controls/Local');
            const nav = safe.getChildByName('Navigation');
            return {top: -safe.position.y, bottom: -nav.position.y - (-app.screen.at('SafeArea/Controls').position.y - local.position.y)};
        });
        assert.ok(fit.top >= 90 && fit.bottom >= 50);
        await tall.close();

        const bad = await open(375, 812);
        await bad.evaluate(() => localStorage.setItem('crazy-cooking.profile.v1.1','{bad'));
        await bad.reload();
        await startEngine(bad, 'UI29');
        assert.equal(await bad.evaluate(() => localStorage.getItem('crazy-cooking.profile.v1.1')), '{bad');
        await bad.evaluate(() => localStorage.removeItem('crazy-cooking.profile.v1.1'));
        await click(bad,'重试');
        await startEngine(bad,'UI02');
        await bad.evaluate(async () => {
            const original = cc.resources.load;
            cc.resources.load = function(key, type, callback) {
                if (key === 'config/Mode') {
                    cc.resources.load = original;
                    queueMicrotask(() => callback(Error('test missing configuration bundle item')));
                    return;
                }
                return original.call(this, key, type, callback);
            };
            await cookingApp().boot();
        });
        assert.equal((await state(bad)).route, 'UI29');
        await click(bad,'重试');
        await startEngine(bad,'UI02');
        const broken = await bad.evaluate(() => {
            const app = cookingApp();
            const item = app.config.baseIngredients[0];
            const row = app.config.arts.get(item.artId);
            app.kit.setArt(new Map([...app.config.arts, [item.artId, { ...row, loadKey: 'missing/spriteFrame' }]]));
            return { id: item.id, fallback: item.iconKey };
        });
        await pathClick(bad, homeControls + 'Lab/Enter');
        await imageReady(bad, 'Ingredients/Viewport/Content/FoodTile ' + broken.id + '/Artwork', broken.fallback);
        await bad.close();
        assert.deepEqual(errors, []);
        console.log('320×680 contrast + reduced motion, 393×932 simulated capsule, corrupt profile, missing table retry and art fallback passed.');
        console.log('Chromium ' + browser.version());
    } finally {
        await browser.close();
        close();
    }
}
run().catch(error => { console.error(error); process.exitCode = 1; });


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
            if (type === 'dishArt' || type === 'dishDetails')
                return node.name === 'RecipeCard' && node.getChildByName('Name').getComponent(cc.Label).string === value ?
                    node.getChildByName(type === 'dishArt' ? 'Artwork' : 'Details') : null;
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
async function stroke(page, ids, type = 'tile') {
    const travel = await Promise.all(ids.map(id => position(page, id, type)));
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
        const node = assetPath.startsWith('@') ? app.kit.root.getChildByPath(assetPath.slice(1)) :
            assetPath ? app.screen.root.getChildByPath(assetPath) : app.screen.root;
        const frame = await app.kit.frame(expected);
        return frame && node?.getComponent(cc.Sprite)?.spriteFrame === frame;
    }, [assetPath, expected]);
}

const homeControls = 'SafeArea/Controls/';
const read = filename => JSON.parse(fs.readFileSync(path.join(project, filename), 'utf8'));
const config = name => read('assets/resources/config/' + name + '.json');

async function verifyUpgradeTutorial(page) {
    const firstPackage = await page.evaluate(() => cc.settings.querySettings('cookingLab', 'buildId'));
    assert.match(firstPackage, /^[0-9a-f-]{36}$/);
    const snapshot = await page.evaluate(() => {
        const app = cookingApp();
        app.changeSetting('tutorialEnabled', false);
        app.startLevel('LEVEL_004');
        return app.progress.profile.active;
    });
    assert.ok(snapshot?.sessionId);
    let build = firstPackage;
    await page.route('**/src/settings.json', async route => {
        const response = await route.fetch();
        const json = await response.json();
        json.cookingLab.buildId = build;
        await route.fulfill({ response, json });
    });
    async function launch(channel, version, packageId, expected) {
        build = packageId;
        await page.evaluate(account => localStorage.setItem('test-account', JSON.stringify(account)),
            { envVersion: channel, version });
        await page.reload();
        await startEngine(page, expected);
        if (expected === 'UI22') {
            assert.equal((await state(page)).key, 'tutorial/stove');
            assert.equal(await page.evaluate(() => cookingApp().screen.at('Coach/Tip/Step').getComponent(cc.Label).string), '第 1 / 9 步');
        }
        const profile = await page.evaluate(() => cookingApp().progress.profile);
        assert.equal(profile.settings.tutorialEnabled, false);
        assert.deepEqual(profile.active, snapshot);
    }
    // A new install starts at home. The same package can resume an unfinished order immediately.
    await launch('develop', '', firstPackage, 'UI24');
    await launch('develop', '', 'package-B', 'UI22');
    // Quitting while still reading already counts as this build's one presentation.
    await launch('develop', '', 'package-B', 'UI24');
    await launch('trial', '', 'package-B', 'UI22');
    await pathClick(page, 'Return');
    assert.equal((await state(page)).route, 'UI24');
    await launch('trial', '', 'package-C', 'UI22');
    await launch('release', '1.0.0', 'package-C', 'UI22');
    await launch('release', '1.0.1', 'package-C', 'UI22');
    await launch('release', '1.0.1', 'package-C', 'UI24');
    await launch('trial', '', 'package-B', 'UI24');
    await launch('other-channel', '', 'package-C', 'UI22');
    // Upgrade from archives written before build receipts existed.
    await page.evaluate(() => cookingApp().progress.update(p => { delete p.tutorialBuilds; }));
    await launch('develop', '', firstPackage, 'UI22');
    await launch('develop', '', firstPackage, 'UI24');
    console.log('Upgrade tutorial: disabled preference, legacy profile, channel promotion, changed builds, repeat launches and active-order recovery passed.');
}
const witnesses = read('config/luban/json/QA/LevelWitness.json');
const art = new Map(config('Art').map(row => [row.artId, row.liveKey]));
const dishArt = id => art.get(config('Dish').find(row => row.id === id).artId);

async function clickBoard(page, id) { await click(page, id, 'tile'); }
async function pathClick(page, p) { await click(page, p, 'path'); }
async function checkDarkTabs(page, path) {
    const labels = await page.evaluate(path => cookingApp().screen.at(path).getComponent(cc.ScrollView).content.children
        .map(tab => tab.getChildByName('Caption').getComponent(cc.Label).string), path);
    assert.deepEqual(labels, ['全部', '南北差异', '地方风味', '味道反差', '口感变化', '香气碰撞']);
}

async function clickBookHint(page, title) {
    await page.evaluate(title => {
        const list = cookingApp().screen.at('Slots').getComponent(cc.ScrollView);
        const row = list.content.children.find(node => node.getChildByName('Title').getComponent(cc.Label).string === title);
        list.scrollToOffset(new cc.Vec2(0, Math.max(0, -row.position.y - 25)), 0);
    }, title);
    await click(page, title, 'label');
}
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
async function hold(page, tile, type, whileHeld, { cancel = false, afterStart } = {}) {
    const [x,y] = await position(page, tile, type);
    const cdp = await page.context().newCDPSession(page);
    try {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{x,y}] });
        if (cancel) await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
        if (afterStart) await afterStart();
        await page.waitForTimeout(550);
        await whileHeld();
    } finally {
        if (!cancel) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await cdp.detach();
    }
}

async function run() {
    const { address, close } = await serveBuild();
    let browser;
    const errors = [];
    async function open(width, height, route = 'UI02', wx = false, shared = false) {
        const options = { viewport: { width, height }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 };
        const page = shared ? await (await browser.newContext(options)).newPage() : await browser.newPage(options);
        if (wx) await page.addInitScript(({width,height}) => {
            window.wx = {
                getAccountInfoSync: () => ({ miniProgram: JSON.parse(localStorage.getItem('test-account') ||
                    '{"envVersion":"develop","version":""}') }),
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
        browser = await chromium.launch({ executablePath: process.env.COOKING_BROWSER || undefined,
            args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
        let page = await open(375, 812);
        await imageReady(page, 'Backdrop/Artwork', 'homeSignature');
        assert.equal(await page.evaluate(() => cookingApp().screen.at('SafeArea/Controls/LevelSelect/Enter/Title')
            .getComponent(cc.Label).string), '正篇食单');
        await screenshot(page, 'home');
        await pathClick(page, homeControls + 'Modes');
        assert.equal((await state(page)).route, 'UI03');
        assert.deepEqual(await page.evaluate(() => [...cookingApp().config.modes.keys()]), ['MAIN', 'LOCAL', 'DARK']);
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
        await pathClick(page, homeControls + 'LevelSelect/Enter');
        assert.equal(await page.evaluate(() => cookingApp().screen.at('Title').getComponent(cc.Label).string), '正篇食单');
        await click(page, '第 4 关 · 两桌午饭', 'label');
        assert.equal((await state(page)).key, 'LEVEL_004');
        await click(page, '开始实验');
        assert.equal((await state(page)).level, 'LEVEL_004');
        assert.deepEqual((await state(page)).solved, []);
        await click(page, '‹'); await click(page, '确认');
        await click(page, '‹');
        await pathClick(page, homeControls + 'Campaign/Enter');
        assert.equal((await state(page)).key, 'LEVEL_001');
        await click(page, '开始实验');
        assert.equal((await state(page)).key, 'tutorial/stove');
        const snapshot = () => page.evaluate(() => JSON.stringify(cookingApp().session.data));
        const beforeTutorial = await snapshot();
        const playerRecords = () => page.evaluate(() => {
            const p = cookingApp().progress.profile;
            return JSON.stringify([p.completedLevels, p.active, p.discoveredDishIds, p.journalHints, p.journalRewards]);
        });
        const recordsBeforePractice = await playerRecords();
        const instruction = () => page.evaluate(() => cookingApp().screen.at('Coach/Tip/Step').getComponent(cc.Label).string);
        assert.equal(await instruction(), '第 1 / 9 步');
        await screenshot(page, 'core-tutorial');
        await pathClick(page, 'Coach/Target');
        await pathClick(page, 'DetailedCourse');
        assert.equal(await instruction(), '第 1 / 95 步');
        await pathClick(page, 'Coach/Target');
        await pathClick(page, 'CoreCourse');
        for (let i = 2; i <= 9; i++) {
            assert.equal(await instruction(), '第 ' + i + ' / 9 步');
            if (i === 2 || i === 4) {
                const ids = i === 2 ? ['I001','I002','I003'] : ['I004','I005','I006'];
                await stroke(page, ids.map(id => 'Practice/UI07/Board/Tiles/FoodTile LEVEL_001_' + id), 'path');
            } else {
                if (i === 9) assert.ok(await page.evaluate(() => !!cookingApp().screen.root.getChildByPath('Practice/UI16/Report')));
                await pathClick(page, i === 9 ? 'Coach/Tip/Continue' : 'Coach/Target');
            }
        }
        assert.equal((await state(page)).route, 'UI07');
        assert.equal(await page.evaluate(() => cookingApp().progress.profile.tutorialFlags.kitchenHandbookV1), 'done');
        assert.equal(await playerRecords(), recordsBeforePractice);
        await pathClick(page, 'TutorialHelp');
        assert.equal(await instruction(), '第 1 / 9 步');
        await pathClick(page, 'DetailedCourse');
        assert.equal(await instruction(), '第 1 / 95 步');
        const total = Number((await instruction()).match(/\/ (\d+) 步/)[1]);
        assert.ok(total > 80);
        assert.equal(await page.evaluate(() => !!cookingApp().screen.root.getChildByName('Handbook')), false);
        const seenPages = new Set();
        for (let i = 1; i <= total; i++) {
            const info = await page.evaluate(() => {
                const root = cookingApp().screen.root, coach = root.getChildByName('Coach');
                return { kind: coach.children.find(n => n.name.startsWith('Gesture-')).name.slice(8),
                    observe: !!coach.getChildByPath('Tip/Continue'), title: coach.getChildByPath('Tip/Instruction').getComponent(cc.Label).string,
                    page: root.getChildByName('Practice').children.at(-1).name };
            });
            assert.equal(await instruction(), '第 ' + i + ' / ' + total + ' 步', info.title);
            seenPages.add(info.page);
            const actualText = path => page.evaluate(path => cookingApp().screen.at('Practice/' + path).getComponent(cc.Label).string, path);
            if (info.page === 'UI17') assert.match(await actualText('UI17/Sheet/Reason'), /槽已满/);
            if (info.page === 'UI24') assert.match(await actualText('UI24/Record/Level'), /粤浙春日桌/);
            if (info.title === '两片木耳已经占了两格') assert.match(await actualText('UI07/Tray/Count'), /^2 ?\/ ?7$/);
            if (info.title === '对照成品上桌后的槽位') assert.match(await actualText('UI07/Tray/Count'), /^0 ?\/ ?7$/);
            if (info.title === '核对已发现的料理') assert.equal(await actualText('UI19/Name'), '糖油粑粑');
            if (info.page === 'UI10' && ['木须肉', '糯米血粑', '凤凰血粑鸭'].includes(await actualText('UI10/Name')))
                await screenshot(page, 'course-' + await actualText('UI10/Name'));
            if (info.kind === 'hold') {
                await pathClick(page, 'Coach/Target');
                assert.equal(await instruction(), '第 ' + i + ' / ' + total + ' 步');
                await hold(page, 'Coach/Target', 'path', async () => assert.match(await instruction(), new RegExp('^第 ' + (i+1) + ' /')));
            } else if (info.kind === 'swipe') {
                const ids = info.title.includes('蒜瓣') ? ['LEVEL_001_I004','LEVEL_001_I005','LEVEL_001_I006'] :
                    ['LEVEL_035_I001','LEVEL_035_I002','LEVEL_035_I003'];
                const paths = ids.map(id => 'Practice/UI07/Board/Tiles/FoodTile ' + id);
                await stroke(page, paths.slice(0,2), 'path');
                assert.equal(await instruction(), '第 ' + i + ' / ' + total + ' 步');
                await screenshot(page, 'course-swipe');
                await stroke(page, paths, 'path');
            } else {
                if (info.page === 'UI26' || info.page === 'UI09' || i === 3) await screenshot(page, 'course-' + info.page);
                await pathClick(page, info.observe ? 'Coach/Tip/Continue' : 'Coach/Target');
            }
            if (errors.length) throw Error(info.title + ': ' + errors.join('\n'));
        }
        for (const expected of ['UI02','UI03','UI04','UI05','UI07','UI08','UI09','UI10','UI13','UI15','UI16','UI17','UI18','UI19','UI20','UI22','UI24','UI25','UI26','UI30'])
            assert.ok(seenPages.has(expected), expected);
        assert.equal((await state(page)).route, 'UI07');
        assert.equal(await page.evaluate(() => cookingApp().progress.profile.tutorialFlags.kitchenHandbookV1), 'done');
        for (const help of ['TutorialHelp', 'ToolTutorialHelp']) {
            await pathClick(page, help);
            assert.equal(await instruction(), '第 1 / 9 步');
            await pathClick(page, 'Coach/Target');
            await pathClick(page, 'Return');
        }
        console.log('完整教学：' + total + ' 步、' + seenPages.size + ' 个实际界面和弹窗。');
        assert.equal(await snapshot(), beforeTutorial);
        assert.equal(await playerRecords(), recordsBeforePractice);
        await imageReady(page, 'Board', 'prepWorktop');
        await page.waitForFunction(async () => {
            const app = cookingApp(), sheet = await app.kit.frame('food/prepA');
            const pepper = app.screen.at('Board/Tiles/FoodTile LEVEL_001_I001/Artwork').getComponent(cc.Sprite).spriteFrame;
            return sheet && pepper?.texture === sheet.texture &&
                pepper.rect.xMax <= sheet.rect.width / 2 && pepper.rect.yMax <= sheet.rect.height / 2;
        });
        const opening = await page.evaluate(() => {
            const app = cookingApp(), rect = path => app.screen.at(path).getComponent(cc.UITransform).getBoundingBoxToWorld();
            const board = rect('Board'), hint = rect('BoardHint'), order = rect('Orders');
            const host = app.screen.at('Board/Tiles'), field = host.getComponent(cc.UITransform);
            const fieldCenter = field.convertToWorldSpaceAR(new cc.Vec3(field.width / 2, -field.height / 2, 0));
            const cards = host.children.map(node => {
                const box = node.getComponent(cc.UITransform);
                const center = box.convertToWorldSpaceAR(new cc.Vec3(box.width / 2, -box.height / 2, 0));
                const contains = p => {
                    const local = box.convertToNodeSpaceAR(p);
                    return local.x >= 0 && local.x <= box.width && local.y <= 0 && local.y >= -box.height;
                };
                return { id: node.name.split(' ').at(-1), box, center, contains };
            }).reverse();
            return {
                choices: app.session.selectable.length,
                rendered: cards.length,
                exposed: cards.filter((card, i) => {
                    let samples = 0;
                    for (const x of [.15, .38, .62, .85]) for (const y of [.15, .38, .62, .85]) {
                        const p = card.box.convertToWorldSpaceAR(new cc.Vec3(x * card.box.width, -y * card.box.height, 0));
                        if (!cards.slice(0, i).some(upper => upper.contains(p))) samples++;
                    }
                    return samples >= 3;
                }).length,
                lastPosition: cards.find(card => card.id === 'LEVEL_001_I008').center,

                side: app.screen.at('Board/Tiles').children[0].getComponent(cc.UITransform).width *
                    app.screen.at('Board/Tiles').children[0].scale.x,
                cue: app.screen.at('Board/Tiles').children.some(n => n.getChildByName('Cue')),
                square: cards.every(({ box }) => box.width === box.height),
                middleFilled: cards.some(card => card.contains(fieldCenter)),
                centersClear: app.session.selectable.every(item => {
                    const { center } = cards.find(card => card.id === item.instanceId);
                    return cards.find(card => card.contains(center)).id === item.instanceId;
                }),
                clearOfControls: order.yMin >= hint.yMax && hint.yMin >= board.yMax && board.yMin >= rect('Offer').yMax,
                boardHeight: app.screen.at('Board/Tiles').getComponent(cc.UITransform).height,
            };
        });
        assert.ok(opening.choices === 10 && opening.rendered === 32 && opening.exposed >= 17 && opening.side === 80.25 && opening.cue && opening.boardHeight >= 320 && opening.clearOfControls &&
            opening.square && opening.middleFilled && opening.centersClear, JSON.stringify(opening));
        const layouts = await page.evaluate(() => {
            const app = cookingApp(), game = app.session, initial = game.data.capacity;
            const read = () => {
                const size = path => app.screen.at(path).getComponent(cc.UITransform);
                const slots = app.screen.at('Tray/Slots');
                const last = slots.children[slots.children.length - 1];
                const lastBottom = -last.position.y + last.getComponent(cc.UITransform).height * last.scale.y;
                return { tray: size('Tray').height, board: size('Board/Tiles').height,
                    count: slots.children.length, fits: lastBottom === size('Tray/Slots').height,
                    bottom: size('Tray').getBoundingBoxToWorld().yMin };
            };
            const result = [read()];
            try {
                for (const capacity of [8, 9]) {
                    game.data.capacity = capacity;
                    app.render();
                    result.push(read());
                }
            } finally {
                game.data.capacity = initial;
                app.render();
            }
            return result;
        });
        assert.deepEqual(layouts.map(row => row.count), [7, 8, 9]);
        for (const twoRows of layouts.slice(1)) {
            const saved = twoRows.tray - layouts[0].tray;
            assert.ok(saved > 0 && layouts[0].board - twoRows.board === saved);
            assert.ok(layouts[0].fits && twoRows.fits && Math.abs(twoRows.bottom - layouts[0].bottom) < 0.01);
        }
        await screenshot(page, 'opening-board');
        await hold(page, 'LEVEL_001_I003', 'tile', async () => assert.deepEqual((await state(page)).sheets, []), { cancel: true });
        const detailWhileHeld = async () => assert.deepEqual((await state(page)).sheets, ['UI30']);
        await hold(page, 'LEVEL_001_I003', 'tile', detailWhileHeld);
        assert.deepEqual((await state(page)).sheets, ['UI30']);
        assert.equal((await state(page)).moves, 0);
        await page.waitForFunction(() => cookingApp().kit.root.getChildByPath('UI30/Sheet/Artwork')
            ?.getComponent(cc.Sprite)?.spriteFrame?.name.startsWith('food/'));
        await screenshot(page, 'ingredient-detail');
        await click(page, '我知道了');
        await stroke(page, ['LEVEL_001_I001', 'LEVEL_001_I002', 'LEVEL_001_I003']);
        assert.equal((await state(page)).groups, 1, JSON.stringify(await state(page)));
        assert.equal((await state(page)).moves, 3);
        await clickBoard(page, 'LEVEL_001_I007');
        await hold(page, 'LEVEL_001_I007', 'tile', detailWhileHeld);
        assert.deepEqual((await state(page)).sheets, ['UI30']);
        await click(page, '我知道了');
        const caps = ['LEVEL_001_T07_1', 'LEVEL_001_T01_1'];
        for (const cap of caps) await clickBoard(page, cap);
        await stroke(page, ['LEVEL_001_I004', 'LEVEL_001_I005', 'LEVEL_001_I006']);
        assert.equal((await state(page)).groups, 2);
        const looseTiles = witnesses.filter(row => row.levelId === 'LEVEL_001' && row.action === 'CLICK' &&
            row.target.includes('_T') && !caps.includes(row.target));
        let checkedMatchCue = false;
        for (const row of looseTiles) {
            if (!checkedMatchCue) checkedMatchCue = await page.evaluate(id => {
                const app = cookingApp(), node = app.screen.at('Board/Tiles').children.find(n => n.name.endsWith(' ' + id));
                return node?.getChildByName('Cue')?.getComponent(cc.Label).string === '可三同' &&
                    node.getChildByName('Accent').active;
            }, row.target);
            await clickBoard(page, row.target);
        }
        assert.ok(checkedMatchCue, 'the third matching ingredient carries a visible cue before collection');
        assert.ok(await page.evaluate(expected => {
            const host = cookingApp().screen.at('Board/Tiles');
            const last = host.children[0].getComponent(cc.UITransform);
            const center = last.convertToWorldSpaceAR(new cc.Vec3(last.width/2, -last.height/2, 0));
            return host.children.length === 1 && Math.hypot(center.x - expected.x, center.y - expected.y) < .1;
        }, opening.lastPosition), 'the final ingredient stays where it was dealt');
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
        assert.equal(first.groups, 2 + (caps.length + looseTiles.length) / 3);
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
        await imageReady(page, 'Backdrop/Artwork', 'paper');
        assert.equal((await state(page)).route, 'UI18');
        const visibleRecipes = await page.evaluate(() => {
            const app = cookingApp();
            const cards = app.screen.at('SafeArea/Recipes/Viewport/Content').children;
            return cards.slice(0, 3).map(card => ({
                name: card.getChildByName('Name').getComponent(cc.Label).string,
                status: card.getChildByName('Category').getComponent(cc.Label).string.split(' · ').at(-1),
                dimmed: card.getChildByName('Artwork').getComponent(cc.Sprite).color.toHEX() !== 'ffffff' ||
                    !!card.getChildByName('UndiscoveredShade'),
            }));
        });
        assert.deepEqual(visibleRecipes, ['DISH_XIANG_01', 'DISH_XIANG_11', 'DISH_XIANG_02'].map((id, i) => ({
            name: config('Dish').find(dish => dish.id === id).name,
            status: i < 2 ? '已做' : '未做',
            dimmed: false,
        })));
        await page.waitForFunction(() => cookingApp().screen.at('SafeArea/Recipes/Viewport/Content')
            .children[0]?.getChildByName('Artwork')?.getComponent(cc.Sprite)?.spriteFrame?.name.startsWith('dish/'));
        await screenshot(page, 'album');
        const profileSnapshot = () => page.evaluate(() => JSON.stringify(cookingApp().progress.profile));
        const beforeBook = await profileSnapshot();
        await pathClick(page, 'SafeArea/Help');
        assert.equal((await state(page)).key, 'tutorial/stove');
        assert.equal(await instruction(), '第 1 / 9 步');
        await pathClick(page, 'Return');
        assert.equal((await state(page)).route, 'UI18');
        assert.equal(await profileSnapshot(), beforeBook);
        const nameOf = id => config('Dish').find(dish => dish.id === id).name;
        await click(page, nameOf('DISH_XIANG_02'), 'dishArt');
        const fromDish = await state(page);
        assert.deepEqual([fromDish.route, fromDish.level], ['UI07', 'LEVEL_002']);
        await click(page, '‹'); await click(page, '确认');
        assert.equal((await state(page)).route, 'UI18');
        await click(page, nameOf('DISH_XIANG_11'), 'dishDetails');
        assert.equal((await state(page)).route, 'UI19');
        await click(page, '前往风味寻访');
        assert.equal((await state(page)).level, 'RT_XIANG_1_04');
        await click(page, '‹'); await click(page, '确认');
        assert.equal((await state(page)).route, 'UI19');
        await click(page, '‹');
        assert.equal(await page.evaluate(() => cookingApp().screen.at('SafeArea/Rare').active), false);
        await pathClick(page, 'SafeArea/FiltersToggle');
        await pathClick(page, 'SafeArea/Rare');
        await pathClick(page, 'SafeArea/Recipes/Viewport/Content/RecipeCard/Details');
        assert.equal((await state(page)).route, 'UI20');
        const journalArt = await page.evaluate(() => {
            const app = cookingApp();
            return app.unknownArt(app.config.recipes.get(app.page.key).outputDishId);
        });
        await imageReady(page, 'Hero/Artwork', journalArt);
        await screenshot(page, 'journal-riddle');
        assert.equal(await page.evaluate(() => cookingApp().screen.at('Enter/Caption').getComponent(cc.Label).string),
            '挑战正篇第 4 关');
        await clickBookHint(page, '再给一点线索  ›');
        await clickBookHint(page, '看完整备料  ›');
        assert.equal((await state(page)).route, 'UI20');
        await click(page, '‹');
        await pathClick(page, 'SafeArea/Recipes/Viewport/Content/RecipeCard/Artwork');
        const optional = await state(page);
        assert.deepEqual([optional.route, optional.level], ['UI07', 'LEVEL_004']);
        assert.equal(await page.evaluate(() => cookingApp().session.data.cookbookDishId), 'DISH_XIANG_04');
        assert.equal(await page.evaluate(() => cookingApp().screen.at('Board/Tiles').children
            .find(node => node.name.endsWith(' LEVEL_004_COOKBOOK_1'))?.getChildByName('Cue')
            .getComponent(cc.Label).string), '加做用料');
        await screenshot(page, 'cookbook-ingredients');
        await clickBoard(page, 'LEVEL_004_COOKBOOK_1');
        await page.reload();
        await startEngine(page, 'UI24');
        await click(page, '恢复实验');
        assert.equal(await page.evaluate(() => cookingApp().session.data.cookbookDishId), 'DISH_XIANG_04');
        await clickBoard(page, 'LEVEL_004_COOKBOOK_2');
        await clickBoard(page, 'LEVEL_004_COOKBOOK_3');
        await applyCraft(page);
        const cookbookCraft = await state(page);
        assert.deepEqual(cookbookCraft.sheets, ['UI10']);
        assert.ok(cookbookCraft.discovered.includes('DISH_XIANG_04'));
        assert.ok(!cookbookCraft.solved.includes('LEVEL_004'));
        await click(page, '继续实验');
        await click(page, '‹'); await click(page, '确认');
        const backInBook = await state(page);
        assert.equal(backInBook.route, 'UI18');
        assert.ok(backInBook.discovered.includes('DISH_XIANG_04'));
        await pathClick(page, 'SafeArea/Dark');
        await checkDarkTabs(page, 'SafeArea/CuisineTabs');
        await click(page, '南北差异');
        await click(page, '咸豆腐脑', 'dishDetails');
        await clickBookHint(page, '对照吃法 · 甜豆腐脑  ›');
        assert.equal(await page.evaluate(() => cookingApp().screen.at('Name').getComponent(cc.Label).string), '甜豆腐脑');
        await screenshot(page, 'paired-tofu');
        await clickBookHint(page, '对照吃法 · 咸豆腐脑  ›');
        await click(page, '‹');
        assert.equal((await state(page)).route, 'UI18');
        await click(page, '香气碰撞');
        assert.match(await page.evaluate(() => cookingApp().screen.at('SafeArea/TastingGuide').getComponent(cc.Label).string), /研究所试作/);
        await click(page, '地方风味');
        await click(page, '皮蛋瘦肉粥', 'dishDetails');
        assert.match(await page.evaluate(() => cookingApp().screen.at('Category').getComponent(cc.Label).string), /地方风味.*广东/);
        assert.match(await page.evaluate(() => cookingApp().screen.at('Slots/Viewport/Content').children[0]
            .getChildByName('Body').getComponent(cc.Label).string), /广式早茶.*初尝/);
        await click(page, '‹');
        await click(page, '首页');

        await pathClick(page, homeControls + 'Dark/Enter');
        assert.equal((await state(page)).route, 'UI25');
        await checkDarkTabs(page, 'DarkTabs');
        const visibleOrders = () => page.evaluate(() => cookingApp().screen.at('Levels/Viewport/Content').children.map(
            card => card.getChildByName('Index').getComponent(cc.Label).string));
        assert.match(await page.evaluate(() => cookingApp().screen.at('Chapter/Count').getComponent(cc.Label).string), /0 \/ 87/);
        assert.ok((await visibleOrders()).length < 15);
        await page.evaluate(() => cookingApp().screen.at('Levels').getComponent(cc.ScrollView).scrollToBottom(0.1));
        await page.waitForFunction(() => cookingApp().screen.at('Levels/Viewport/Content').children.some(card =>
            card.getChildByName('Index').getComponent(cc.Label).string === '咸粢饭团'));
        await page.waitForFunction(() => !cookingApp().screen.at('Levels').getComponent(cc.ScrollView).isAutoScrolling());
        await click(page, '咸粢饭团', 'label');
        assert.match(await page.evaluate(() => cookingApp().screen.at('Conditions/Rules').getComponent(cc.Label).string), /萝卜干/);
        await click(page, '‹');
        await click(page, '南北差异');
        assert.match(await page.evaluate(() => cookingApp().screen.at('Chapter/Count').getComponent(cc.Label).string), /0 \/ 8$/);
        assert.deepEqual((await visibleOrders()).slice(0, 4), ['咸豆腐脑', '甜豆腐脑', '鲜肉咸粽子', '蘸糖甜粽子']);
        await screenshot(page, 'paired-orders');
        await click(page, '地方风味');
        assert.deepEqual((await visibleOrders()).slice(0, 4), ['皮蛋瘦肉粥', '恭城油茶', '糍粑辣椒', '菜脯蛋']);
        assert.match(await page.evaluate(() => cookingApp().screen.at('Chapter/Count').getComponent(cc.Label).string), /0 \/ 15/);
        await screenshot(page, 'dark-orders');
        await click(page, '恭城油茶', 'label');
        assert.match(await page.evaluate(() => cookingApp().screen.at('Conditions/Rules').getComponent(cc.Label).string), /广西恭城.*炒米/);
        await click(page, '‹');
        await click(page, '全部');
        await click(page, '葱香茶雪', 'label');
        await click(page, '开始实验');
        for (const row of witnesses.filter(row => row.levelId === 'DARK_03')) {
            if (row.action === 'CRAFT') break;
            await clickBoard(page,row.target);
        }
        await applyCraft(page);
        assert.deepEqual((await state(page)).sheets, ['UI10']);
        await page.waitForFunction(key => cookingApp().kit.root.getChildByPath('UI10/Display/Artwork')
            ?.getComponent(cc.Sprite)?.spriteFrame?.name === key, dishArt('LAB_05'));
        await click(page, '继续实验');
        await screenshot(page, 'tea-freeze');
        const frozenId = await page.evaluate(() => cookingApp().session.remainingBoard.find(item => item.freeze === 2)?.instanceId);
        assert.ok(frozenId);
        const pilePositions = () => page.evaluate(() => cookingApp().screen.at('Board/Tiles').children.map(
            node => [node.name, node.position.x, node.position.y]));
        const originalPositions = await pilePositions();
        await page.reload();
        await startEngine(page, 'UI24');
        await click(page, '恢复实验');
        assert.deepEqual(await pilePositions(), originalPositions);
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
        await pathClick(small, 'HelpLink');
        assert.match(await small.evaluate(() => cookingApp().screen.at('Coach/Tip/Step').getComponent(cc.Label).string), /^第 1 \//);
        await pathClick(small, 'Return');
        assert.equal((await state(small)).route, 'UI21');
        await pathClick(small, 'Preferences/reducedMotion');
        await pathClick(small, 'Preferences/highContrast');
        assert.ok(await small.evaluate(() => cookingApp().settings.highContrast && cookingApp().settings.reducedMotion));
        await click(small, '‹');
        await screenshot(small,'narrow-contrast-home');
        await pathClick(small, homeControls + 'Campaign/Enter');
        await click(small, '开始实验'); await pathClick(small, 'Return');
        await screenshot(small,'narrow-contrast-board');
        await small.evaluate(() => {
            const app = cookingApp();
            app.startLevel('LEVEL_013', undefined, 'MAIN', true);
            if (['Undo', 'Remove', 'Shuffle', 'Expand', 'More'].some(path => app.screen.at(path).active))
                throw Error('Empty tool inventory exposes actions');
            const game = app.session;
            const recipe = game.config.recipesByDish.get('LAB_01');
            const slot = game.config.slots.get(recipe.recipeId)[0];
            const ingredient = game.selectable.find(tile => game.cookbookIngredientIds.has(tile.instanceId) &&
                game.recipes.accepts(slot, tile));
            if (!ingredient || !game.click(ingredient.instanceId)) throw Error('Test ingredient unavailable');
            app.finishOperation();
            game.level.toolStocks.TOOL_HINT = game.data.toolStocks.TOOL_HINT = 1;
            if (!game.useTool('TOOL_HINT')) throw Error('Hint unavailable');
            app.finishOperation();
            const tiles = app.screen.at('Board/Tiles');
            if (!tiles.getComponentsInChildren(cc.Label).some(label => label.string === '可配菜'))
                throw Error('Missing recipe cue after hint');
            if (!game.click(game.selectable[0].instanceId)) throw Error('Following move unavailable');
            app.finishOperation();
            if (app.hintActive) throw Error('Hint outlasted the following move');
        });
        const targetId = await small.evaluate(() => {
            const app = cookingApp(), game = app.session;
            game.level.toolStocks.TOOL_REMOVE = game.data.toolStocks.TOOL_REMOVE = 1;
            app.render();
            return game.toolTargets('TOOL_REMOVE')[0].instanceId;
        });
        await pathClick(small, 'More');
        await pathClick(small, '@UI13/Sheet/TutorialHelp');
        assert.equal((await state(small)).key, 'tutorial/stove');
        await pathClick(small, 'Return');
        assert.deepEqual((await state(small)).sheets, ['UI13']);
        await pathClick(small, '@UI13/Sheet/Return');
        await pathClick(small, 'Remove');
        await hold(small, targetId, 'tile', async () => {
            assert.equal(await small.evaluate(() => cookingApp().toolTarget), targetId);
        });
        assert.equal(await small.evaluate(() => cookingApp().session.data.toolStocks.TOOL_REMOVE), 1);
        await pathClick(small, '@UI26/Sheet/Cancel');
        await hold(small, targetId, 'tile', async () => assert.deepEqual((await state(small)).sheets, ['UI30']), {
            afterStart: () => small.evaluate(() => {
                const app = cookingApp();
                app.session.level.timeLimitSeconds = 60;
                app.update(1.01);
            }),
        });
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
        await verifyUpgradeTutorial(tall);
        await tall.close();

        const bad = await open(375, 812, 'UI02', false, true);
        const concurrent = await bad.context().newPage();
        await concurrent.goto(address);
        await startEngine(concurrent, 'UI29');
        assert.match(await concurrent.evaluate(() => cookingApp().errorMessage), /另一个窗口/);
        await concurrent.close();
        await bad.evaluate(() => localStorage.setItem('crazy-cooking.profile.v1.1','{bad'));
        await bad.reload();
        await startEngine(bad, 'UI29');
        assert.equal(await bad.evaluate(() => localStorage.getItem('crazy-cooking.profile.v1.1')), '{bad');
        await click(bad, '新建档案');
        await click(bad, '确认新建档案');
        assert.equal(await bad.evaluate(() => localStorage.getItem('crazy-cooking.profile.v1.1.damaged')), '{bad');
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
            const item = app.config.baseIngredients.find(row => row.name === '鲜青椒');
            const frame = app.kit.frame.bind(app.kit);
            app.kit.frame = key => key === 'food/prepA' ? Promise.resolve(null) : frame(key);
            const row = app.config.arts.get(item.artId);
            app.kit.setArt(new Map([...app.config.arts, [item.artId, { ...row, loadKey: 'missing/spriteFrame' }]]));
            return item.iconKey;
        });
        await pathClick(bad, homeControls + 'Campaign/Enter');
        await click(bad, '开始实验');
        await pathClick(bad, 'Return');
        await imageReady(bad, 'Board/Tiles/FoodTile LEVEL_001_I001/Artwork', broken);
        await bad.close();
        assert.deepEqual(errors, []);
        console.log('320×680 contrast + reduced motion, 393×932 simulated capsule, corrupt profile, missing table retry and art fallback passed.');
        console.log('Chromium ' + browser.version());
    } finally {
        await browser?.close();
        close();
    }
}
run().catch(error => { console.error(error); process.exitCode = 1; });

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { chromium } = require(process.env.COOKING_PLAYWRIGHT || 'playwright');
const project = path.resolve(__dirname, '..');
const root = path.join(project, 'build', 'web-mobile');
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json',
    '.css': 'text/css', '.wasm': 'application/wasm', '.wav': 'audio/wav', '.png': 'image/png', '.jpg': 'image/jpeg' };
const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost').pathname;
    if (url === '/favicon.ico') { res.statusCode = 204; return res.end(); }
    const file = path.join(root, url === '/' ? 'index.html' : decodeURIComponent(url));
    if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        res.statusCode = 404;
        return res.end();
    }
    if (mime[path.extname(file)]) res.setHeader('Content-Type', mime[path.extname(file)]);
    fs.createReadStream(file).pipe(res);
});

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
        const node = type === 'path' ? app.screen.at(value) : find(app.kit.root);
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
async function stroke(page, from, to) {
    const [a,b] = await Promise.all([position(page, from, 'tile'), position(page, to, 'tile')]);
    const cdp = await page.context().newCDPSession(page);
    try {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x:a[0], y:a[1] }] });
        for(let i=1;i<=8;i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints:
            [{ x:a[0]+(b[0]-a[0])*i/8, y:a[1]+(b[1]-a[1])*i/8 }] });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } finally { await cdp.detach(); }
}

const state = page => page.evaluate(() => {
    const app = cookingApp(), g = app.session;
    return { route: app.page.id, sheets: app.sheets.map(s => s.id), tray: g?.data.tray.map(item => item.configId),
        moves: g?.data.moves, score: g?.data.score, recipes: app.progress.profile.discoveredRecipeIds,
        solved: Object.keys(app.progress.profile.completedLevels),
        selection: app.bookCategory, discoveredLabel: hasLabel(app.kit.root, '臭豆腐草莓披萨') };
    function hasLabel(node, text) {
        return node.activeInHierarchy && (node.getComponent(cc.Label)?.string.includes(text) || node.children.some(child => hasLabel(child, text)));
    }
});
async function screenshot(page, name) {
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    return page.screenshot({ path: path.join(project, 'temp', 'preview-' + name + '.png') });
}

const homeControls = 'SafeArea/Controls/';
async function checkHomeLayout(page) {
    const layout = await page.evaluate((controls) => {
        const app = cookingApp(), v = app.screen;
        const camera = app.node.getComponent(cc.Canvas).cameraComponent;
        const canvas = document.querySelector('canvas'), rect = canvas.getBoundingClientRect();
        function box(path) {
            const t = v.at(path).getComponent(cc.UITransform);
            const p = camera.worldToScreen(t.convertToWorldSpaceAR(new cc.Vec3(0, 0, 0)));
            const q = camera.worldToScreen(t.convertToWorldSpaceAR(new cc.Vec3(t.width, -t.height, 0)));
            return { left: p.x * rect.width / canvas.width, right: q.x * rect.width / canvas.width,
                top: rect.height - p.y * rect.height / canvas.height, bottom: rect.height - q.y * rect.height / canvas.height };
        }
        const photo = v.at('Backdrop/Artwork').getComponent(cc.Sprite).spriteFrame.originalSize;
        const entries = ['Campaign', 'Lab', 'Dark'].map(k => controls + k + '/Enter');
        const tabs = v.at('SafeArea/Navigation').children.filter(n => n.getComponent(cc.Button));
        const tabsReadable = tabs.length === 2 && tabs.every(n => {
            const bg = n.getComponent(cc.Sprite), label = n.getChildByName('Caption').getComponent(cc.Label);
            return n.activeInHierarchy && label.enabled && label.color.a > 200 && (!bg?.enabled || bg.color.a > 120);
        });
        return { frame: box('Backdrop'), photo: box('Backdrop/Artwork'), aspect: photo.width / photo.height,
            tabsReadable,
            enabled: entries.every(k => v.at(k).activeInHierarchy && v.at(k).getComponent(cc.Button).interactable),
            entries: entries.map(box), nav: box('SafeArea/Navigation'),
            utilities: ['Modes','Settings'].map(name => box(controls + name)),
            capsule: window.wx?.getMenuButtonBoundingClientRect?.(),
            header: box('SafeArea/Header'), width: rect.width, height: rect.height };
    }, homeControls);
    const { frame, photo, aspect, width, height, entries: [main, lab, dark] } = layout;
    assert.ok(Math.abs(frame.top) < 1 && Math.abs(frame.bottom - height) < 1, 'Cover fills screen height');
    if (width < height) assert.ok(Math.abs(frame.left) < 1 && Math.abs(frame.right - width) < 1, 'Cover fills phone width');
    else assert.ok(Math.abs((frame.right - frame.left) / height - 375 / 812) < .002, 'Desktop home stays portrait');
    assert.ok(photo.left <= frame.left + 1 && photo.right >= frame.right - 1 &&
        photo.top <= frame.top + 1 && photo.bottom >= frame.bottom - 1);
    assert.ok(Math.abs((photo.right - photo.left) / (photo.bottom - photo.top) - aspect) < .002, 'Undistorted photo');
    assert.ok(layout.enabled && layout.tabsReadable && main.bottom < lab.top && lab.right < dark.left &&
        dark.bottom < layout.nav.top && layout.nav.bottom <= height);
    assert.ok(layout.header.bottom < main.top && main.top > height * .55, 'Food stays visible between header and controls');
    const [modes, settings] = layout.utilities;
    assert.ok(main.right < modes.left && modes.right < settings.left && settings.right <= frame.right,
        'Utilities fit next to the campaign entry');
    for (const button of layout.utilities) {
        assert.ok(Math.abs(button.top - main.top) < 1 && Math.abs(button.bottom - main.bottom) < 1);
        if (layout.capsule) assert.ok(button.top > layout.capsule.bottom, 'Utility clears WeChat menu');
    }
    for (const b of [main, lab, dark]) assert.ok(b.bottom - b.top >= 43.9 && b.left >= frame.left && b.right <= frame.right);
}

async function run() {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const address = 'http://127.0.0.1:' + server.address().port;
    const browser = await chromium.launch({
        executablePath: process.env.COOKING_BROWSER || undefined,
        args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    });
    const errors = [];
    async function open(height, width = 375, density = 1, captureLoading = false, wechatInsets) {
        const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: density, hasTouch: true, isMobile: true });
        if (wechatInsets) await page.addInitScript(({ width, height, capsuleTop, homeInset }) => {
            window.wx = {
                getWindowInfo: () => ({ screenWidth: width, screenHeight: height,
                    safeArea: { top: capsuleTop - 4, bottom: height - homeInset } }),
                getMenuButtonBoundingClientRect: () => ({ left: width - 96, right: width - 8,
                    top: capsuleTop, bottom: capsuleTop + 32 }),
            };
        }, { width, height, ...wechatInsets });
        page.on('console', entry => { if (entry.type() === 'error') console.error(entry.text()); });
        page.on('pageerror', error => {
            errors.push(error.stack ?? error.message);
            console.error(error.stack ?? error.message);
        });
        let finishLoading;
        if (captureLoading) {
            const asset = JSON.parse(fs.readFileSync(path.join(project, 'assets/resources/config/GlobalSetting.json.meta')));
            const gate = new Promise(resolve => { finishLoading = resolve; });
            await page.route('**/' + asset.uuid + '.json', async route => {
                await gate;
                await route.continue();
            });
        }
        try {
            await page.goto(address);
            if (captureLoading) {
                await startEngine(page, 'UI01');
                await screenshot(page, 'banquet-loading');
            }
        } finally { finishLoading?.(); }
        await startEngine(page, 'UI02');
        return page;
    }
    try {
        const wechat = await open(852, 393, 2, false, { capsuleTop: 59, homeInset: 34 });
        await checkHomeLayout(wechat);
        await screenshot(wechat, 'home-wechat-insets');
        for (const [button, route] of [['玩法','UI03'], ['设置','UI21']]) {
            await click(wechat, button);
            assert.equal((await state(wechat)).route, route);
            await screenshot(wechat, route === 'UI03' ? 'mode-selection' : 'preferences');
            await click(wechat, '‹');
            assert.equal((await state(wechat)).route, 'UI02');
        }
        await wechat.close();
        const wide = await open(900, 1600);
        await checkHomeLayout(wide);
        await screenshot(wide, 'landscape-home');
        await click(wide, '玩法');
        assert.equal((await state(wide)).route, 'UI03');
        await click(wide, 'Dark/Enter', 'path');
        assert.equal((await state(wide)).route, 'UI25');
        await click(wide, '28', 'label');
        await click(wide, '开始实验');
        assert.equal((await state(wide)).route, 'UI07');
        assert.deepEqual(await wide.evaluate(() => [cookingApp().session.level.levelId, cookingApp().session.data.levelMode]), ['LEVEL_028','dark']);
        await click(wide, '‹');
        await click(wide, '确认');
        assert.equal((await state(wide)).route, 'UI25');
        await click(wide, '‹');
        await click(wide, '‹');
        await click(wide, '开始第 1 关');
        assert.equal((await state(wide)).route, 'UI05');
        await wide.close();
        const page = await open(812, 375, 2, true);
        await checkHomeLayout(page);
        for (const height of [680, 812]) {
            await page.setViewportSize({ width: 375, height });
            await page.waitForFunction(h => Math.abs(cookingApp().screen.at('Backdrop').getComponent(cc.UITransform).height - h) < 1, height);
            await checkHomeLayout(page);
        }
        assert.deepEqual((await state(page)).solved, []);
        await click(page, '设置');
        assert.equal((await state(page)).route, 'UI21');
        await click(page, '‹');
        await click(page, '图鉴');
        await click(page, '黑暗');
        await click(page, 'SafeArea/Recipes/Viewport/Content/RecipeCard', 'path');
        assert.equal((await state(page)).route, 'UI20');
        await click(page, '‹');
        assert.equal((await state(page)).selection, 'DARK');
        const checkTab = (tab) => page.evaluate(tab => {
            const app = cookingApp(), bar = app.screen.at('SafeArea/Navigation');
            return app.pages.length === 1 && ['Home', 'Book'].every(name =>
                bar.getChildByPath(name + '/Mark').active === (tab === name));
        }, tab);
        assert.ok(await checkTab('Book'));
        await click(page, '图鉴');
        assert.ok(await checkTab('Book'));
        await click(page, '首页');
        assert.ok(await checkTab('Home'));
        await click(page, '图鉴');
        assert.equal((await state(page)).selection, 'DARK');
        await screenshot(page, 'collection-tab');
        await page.evaluate(() => cookingApp().screen.at('SafeArea/Recipes').getComponent(cc.ScrollView)
            .scrollToOffset(new cc.Vec2(0, 300), .12));
        await page.waitForFunction(() => Math.abs(cookingApp().bookScroll - 300) < 1);
        await click(page, '首页');
        await click(page, '图鉴');
        assert.ok(await page.evaluate(() => Math.abs(cookingApp().screen.at('SafeArea/Recipes')
            .getComponent(cc.ScrollView).getScrollOffset().y - 300) < 1));
        await click(page, 'SafeArea/Search', 'path');
        await page.keyboard.insertText('未收录的菜');
        await page.keyboard.press('Enter');
        await page.waitForFunction(() => cookingApp().bookSearch === '未收录的菜');
        await click(page, '首页');
        await click(page, '图鉴');
        assert.ok(await page.evaluate(() => cookingApp().screen.at('SafeArea/Empty').active &&
            cookingApp().screen.at('SafeArea/Search').getComponent(cc.EditBox).string === '未收录的菜'));
        await page.reload();
        await startEngine(page, 'UI18');
        assert.ok(await checkTab('Book'));
        await click(page, '首页');
        await screenshot(page, 'home-open-modes');
        await click(page, homeControls + 'Lab/Enter', 'path');
        assert.equal((await state(page)).route, 'UI14');
        await click(page, 'ING_TOMATO', 'tile');
        assert.deepEqual((await state(page)).tray, ['ING_TOMATO']);
        await page.waitForFunction(async () => {
            const app = cookingApp(), tiles = app.screen.at('Ingredients/Viewport/Content').children;
            const ready = await Promise.all(tiles.map(async tile => {
                const item = app.config.item(tile.name.split(' ').pop());
                const frame = await app.kit.frame(item.iconKey);
                return frame && tile.getChildByName('Artwork').getComponent(cc.Sprite).spriteFrame === frame;
            }));
            return ready.length > 0 && ready.every(Boolean);
        });
        await screenshot(page, 'free-kitchen');
        await click(page, '‹');
        await click(page, '确认');
        assert.equal((await state(page)).route, 'UI02');
        await click(page, '开始第 1 关');
        assert.equal((await state(page)).route, 'UI05');
        await click(page, '开始实验');
        assert.deepEqual((await state(page)).sheets, ['UI06']);
        await screenshot(page, 'tutorial-sheet');
        await click(page, '我知道了');
        await screenshot(page, 'opening-board');
        const witness = JSON.parse(fs.readFileSync(path.join(project, 'config/luban/json/QA/LevelWitness_关卡路径.json'), 'utf8'));
        for (const row of witness.filter(r => r.levelId === 'LEVEL_001')) await click(page, row.target, 'tile');
        assert.equal((await state(page)).route, 'UI16');
        assert.deepEqual((await state(page)).solved, ['LEVEL_001']);
        await screenshot(page, 'level-report');
        await page.reload();
        await startEngine(page, 'UI02');
        assert.deepEqual((await state(page)).solved, ['LEVEL_001']);
        console.log('375×812: launch, tutorial, three-match, win, persistent progress.');
        await page.evaluate(() => {
            const app = cookingApp();
            app.progress.update(profile => {
                for (const level of app.config.levels.slice(0, 10))
                    profile.completedLevels[level.levelId] = { bestScore: 0, bestStars: 1 };
                profile.discoveredRecipeIds = Array.from(app.config.recipes.values())
                    .filter(r => r.enabled).slice(0, 9).map(r => r.recipeId);
            });
            app.render();
        });
        assert.deepEqual(await page.evaluate(controls => {
            const v = cookingApp().screen;
            return ['SafeArea/Header/CampaignProgress/Count','SafeArea/Header/Collection/Count',
                controls + 'Campaign/Enter/Caption', controls + 'Lab/Enter/Title', controls + 'Dark/Enter/Title']
                .map(path => v.at(path).getComponent(cc.Label).string);
        }, homeControls), ['10 / 36','9 / 184','开始第 11 关','自由实验','黑暗料理挑战']);
        await screenshot(page, 'home-hero');
        await click(page, homeControls + 'Lab/Enter', 'path');
        assert.equal((await state(page)).route, 'UI14');
        await page.close();

        const small = await open(568);
        await checkHomeLayout(small);
        await screenshot(small, 'home-hero-short');
        await click(small, '开始第 1 关');
        await click(small, '开始实验');
        await click(small, '我知道了');
        await click(small, 'LEVEL_001_I001', 'tile');
        await click(small, 'LEVEL_001_I001', 'tile');
        assert.deepEqual((await state(small)).sheets, ['UI30']);
        await click(small, '我知道了');
        await click(small, 'Ⅱ');
        await click(small, '设置');
        assert.equal((await state(small)).route, 'UI21');
        await click(small, '‹');
        assert.deepEqual((await state(small)).sheets, ['UI15']);
        await click(small, '继续实验');
        assert.equal((await state(small)).moves, 1);
        await screenshot(small, 'short');
        await small.reload();
        await startEngine(small, 'UI24');
        await click(small, '返回首页');
        await click(small, '继续未完成的实验');
        assert.equal((await state(small)).route, 'UI24');
        await click(small, '恢复实验');
        assert.deepEqual((await state(small)).tray, ['ING_TOMATO']);
        assert.equal((await state(small)).moves, 1);
        await click(small, '‹');
        assert.deepEqual((await state(small)).sheets, ['UI23']);
        await click(small, '取消');
        assert.equal((await state(small)).moves, 1);
        await click(small, 'LEVEL_001_I005', 'tile');
        await stroke(small, 'LEVEL_001_I006', 'LEVEL_001_I003');
        assert.deepEqual((await state(small)).tray, ['ING_EGG']);
        assert.equal((await state(small)).moves, 4);
        console.log('375×568: pause, restore, cancel exit, and swipe two adjacent exposed tomatoes to complete a triple.');

        const tall = await open(930);
        await checkHomeLayout(tall);
        await screenshot(tall, 'home-hero-tall');
        assert.deepEqual((await state(tall)).solved, []);
        await click(tall, homeControls + 'Dark/Enter', 'path');
        assert.equal((await state(tall)).route, 'UI25');
        const darkOrders = await tall.evaluate(() => cookingApp().screen.at('Levels/Viewport/Content').children
            .map(card => card.getChildByName('Status').getComponent(cc.Label).string));
        assert.equal(darkOrders.length, 8);
        assert.ok(darkOrders.every(status => status === '可挑战'));
        await click(tall, '挑战第 27 关');
        assert.equal((await state(tall)).discoveredLabel, false);
        await click(tall, '开始实验');
        await click(tall, '我知道了');
        const darkPath = witness.filter(r => r.levelId === 'LEVEL_027' && r.action === 'CLICK');
        await click(tall, darkPath[0].target, 'tile');
        await tall.reload();
        await startEngine(tall, 'UI24');
        await click(tall, '返回首页');
        assert.equal(await tall.evaluate(controls => cookingApp().screen.at(controls + 'Campaign/Enter/Caption').getComponent(cc.Label).string, homeControls), '开始第 1 关');
        await click(tall, '继续黑暗料理挑战');
        await click(tall, '恢复实验');
        assert.equal((await state(tall)).moves, 1);
        assert.equal(await tall.evaluate(() => cookingApp().session.data.levelMode), 'dark');
        for (const row of darkPath.slice(1)) await click(tall, row.target, 'tile');
        await click(tall, '1 个配方');
        assert.deepEqual((await state(tall)).sheets, ['UI09']);
        assert.equal((await state(tall)).discoveredLabel, false);
        await screenshot(tall, 'hidden');
        await click(tall, '暂不制作');
        assert.equal((await state(tall)).tray.length, 3);
        await click(tall, '1 个配方');
        await click(tall, '开始实验');
        assert.deepEqual((await state(tall)).sheets, ['UI10']);
        assert.equal((await state(tall)).discoveredLabel, true);
        assert.deepEqual((await state(tall)).recipes, ['RECIPE_D001']);
        assert.equal((await state(tall)).score, 260);
        await tall.waitForFunction(async () => {
            const app = cookingApp(), recipe = app.config.recipes.get('RECIPE_D001');
            const frame = await app.kit.frame(app.config.item(recipe.outputDishId).iconKey);
            const shown = app.kit.root.getChildByPath('UI10/Display/Artwork').getComponent(cc.Sprite);
            return frame && shown.spriteFrame === frame;
        });
        await screenshot(tall, 'discover');
        await click(tall, '继续实验');
        assert.equal((await state(tall)).route, 'UI16');
        await click(tall, '关卡选择');
        assert.equal((await state(tall)).route, 'UI25');
        await tall.evaluate(() => cookingApp().home());
        await click(tall, '图鉴');
        await click(tall, '黑暗');
        await click(tall, '臭豆腐草莓披萨', 'label');
        assert.equal((await state(tall)).route, 'UI19');
        assert.equal((await state(tall)).discoveredLabel, true);
        await screenshot(tall, 'book');
        console.log('375×930: hidden offer, cancel, first reveal, 260 points, collection detail.');
        // Exercise the remaining editor-authored screens through the same route and data binders.
        const visited = await tall.evaluate(() => {
            const app = cookingApp(), seen = new Set();
            function page(id, key) {
                app.go(id, key);
                if (app.screen.root.name !== id) throw Error('Missing page ' + id);
                seen.add(id);
            }
            function sheet(id, key) {
                app.open(id, key);
                if (!app.kit.root.getChildByName(id)) throw Error('Missing overlay ' + id);
                seen.add(id);
                app.close();
            }
            app.home();
            for (const id of ['UI03','UI04','UI21','UI22','UI25','UI28']) page(id);
            page('UI20', 'RECIPE_D002');
            app.lab();
            if (app.page.id !== 'UI14') throw Error('Lab not mounted');
            seen.add('UI14');
            app.labSearch = '不存在的食材';
            app.render();
            if (!app.screen.at('Empty').active) throw Error('Empty search state not visible');
            app.labSearch = '';
            app.render();
            const lab = app.session;
            ['ING_CHILI', 'ING_TOMATO'].forEach(id => lab.addIngredient(id));
            app.render();
            app.pair = lab.pairs()[0].id;
            sheet('UI11');
            lab.clearLab();
            const prepareBurger = () => ['ING_BREAD','ING_LETTUCE','ING_TOMATO'].forEach(id => lab.addIngredient(id));
            prepareBurger();
            app.offer();
            if (!app.kit.root.getChildByName('UI08')) throw Error('Missing recipe selection');
            seen.add('UI08');
            app.close();
            const makeBurger = () => app.operate(() => lab.craft(lab.candidates().find(c => c.recipeId === 'RECIPE_N001')));
            makeBurger();
            app.continueDiscovery();
            lab.clearLab();
            prepareBurger();
            makeBurger();
            if (!app.kit.root.getChildByName('UI27')) throw Error('Missing repeat-craft feedback');
            seen.add('UI27');
            // A deliberate campaign failure, followed by a fresh session with tool stock.
            app.startLevel('LEVEL_001');
            if (app.sheets.length) app.close();
            for (const n of [1,2,4,3,5,7]) {
                if (!app.session.click('LEVEL_001_I' + String(n).padStart(3,'0'))) throw Error('Opening trap unavailable');
            }
            app.finishOperation();
            if (!app.kit.root.getChildByName('UI17')) throw Error('Missing fail sheet');
            seen.add('UI17');
            app.startLevel('LEVEL_001');
            if (app.sheets.length) app.close();
            const target = app.session.selectable[0];
            app.session.applyState(target, 'FROZEN');
            app.render();
            const stateTile = app.screen.at('Board/Tiles').children.find(n => n.name.endsWith(target.instanceId));
            if (!stateTile.getChildByPath('Status/UI12')) throw Error('Missing frozen tile badge');
            seen.add('UI12');
            sheet('UI13');
            app.session.data.toolStocks.TOOL_GUARD = 1;
            sheet('UI26','TOOL_GUARD');
            app.error('资源重试测试', () => app.home());
            if (app.page.id !== 'UI29' || !app.screen.at('Problem/Retry').getComponent(cc.Button).interactable)
                throw Error('Missing resource retry');
            seen.add('UI29');
            return [...seen];
        });
        console.log('Additional route and binder checks: ' + visited.join(', '));
        assert.deepEqual(errors, []);
    } finally {
        await browser.close();
        server.close();
    }
}
run().catch(error => {
    console.error(error);
    server.close();
    process.exitCode = 1;
});


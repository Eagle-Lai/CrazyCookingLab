const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require(process.env.COOKING_PLAYWRIGHT || 'playwright');
const { serveBuild } = require('./serve-web-build.cjs');

async function checkPhone(browser, address, width, height, capsule, gesture) {
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    try {
        await page.addInitScript(({ capsule, gesture }) => {
            window.wx = {
                getWindowInfo: () => ({ screenWidth: innerWidth, screenHeight: innerHeight,
                    safeArea: { top: 20, bottom: innerHeight - gesture } }),
                getMenuButtonBoundingClientRect: () => ({ bottom: capsule }),
            };
        }, { capsule, gesture });
        await page.goto(address);
        await page.waitForFunction(() => !!window.System);
        await page.evaluate(async () => {
            window.cc = await System.import('cc');
            window.getApp = () => cc.director.getScene()?.getChildByName('Canvas')?.getComponent('LabApp');
        });
        await page.waitForFunction(() => getApp()?.page.id === 'UI02', null, { timeout: 90000 });
        const checked = await page.evaluate(({ capsule, gesture }) => {
            const app = getApp();
            app.changeSetting('reducedMotion', true);
            app.changeSetting('tutorialEnabled', false);
            app.startLevel('LEVEL_001', undefined, 'MAIN', true);
            const recipe = app.config.recipes.values().next().value.recipeId;
            const item = app.session.data.board[0].instanceId;
            const canvas = document.querySelector('canvas');
            function rect(node) {
                const box = node.getComponent(cc.UITransform);
                const camera = app.node.getComponent(cc.Canvas).cameraComponent;
                const point = (x, y) => camera.worldToScreen(box.convertToWorldSpaceAR(new cc.Vec3(x, y)));
                const p = point(-box.anchorX * box.width, (1 - box.anchorY) * box.height);
                const q = point((1 - box.anchorX) * box.width, -box.anchorY * box.height);
                return { left: p.x * innerWidth / canvas.width, right: q.x * innerWidth / canvas.width,
                    top: innerHeight * (1 - p.y / canvas.height), bottom: innerHeight * (1 - q.y / canvas.height) };
            }
            function fills(node) {
                const r = rect(node);
                if ([r.left, r.top, r.right - innerWidth, r.bottom - innerHeight].some(n => Math.abs(n) > 2))
                    throw Error(node.name + ' 未铺满视口 ' + JSON.stringify(r));
            }
            function safe(node) {
                const r = rect(node);
                if (r.top < capsule - 2 || r.bottom > innerHeight - gesture + 2 || r.left < -2 || r.right > innerWidth + 2)
                    throw Error(app.page.id + '/' + node.name + ' 超出安全区 ' + JSON.stringify(r));
            }
            const routes = ['UI01','UI02','UI03','UI04','UI05','UI07','UI16','UI18','UI19','UI20',
                'UI21','UI22','UI24','UI25','UI28','UI29'];
            for (const id of routes) {
                const key = ['UI19','UI20'].includes(id) ? recipe : id === 'UI22' ? 'tutorial/stove' : 'LEVEL_001';
                app.pages = [{ id, key, result: { game: app.session, victory: null, discoveryCount: 0 } }];
                app.render();
                fills(app.screen.root);
                for (const node of app.screen.root.children)
                    if (node.activeInHierarchy && node.getComponent(cc.Button)) safe(node);
            }
            app.pages = [{ id: 'UI07', key: 'LEVEL_001' }];
            const overlays = ['UI08','UI09','UI10','UI11','UI13','UI15','UI17','UI23','UI26','UI30'];
            for (const id of overlays) {
                const key = id === 'UI10' ? recipe : id === 'UI26' ? 'TOOL_REMOVE' : id === 'UI30' ? item : '';
                app.sheets = [{ id, key }];
                app.render();
                const root = app.kit.root.getChildByName(id);
                fills(root);
                if (id === 'UI10') safe(root.getChildByName('Continue'));
                else { fills(root.getChildByName('Scrim')); safe(root.getChildByName('Sheet')); }
            }
            app.sheets = [];
            app.render();
            const board = rect(app.screen.at('Board')), tray = rect(app.screen.at('Tray'));
            const button = app.screen.at('Menu');
            safe(button);
            if (board.bottom > tray.top + 1 || board.bottom - board.top < innerHeight / 4)
                throw Error('棋盘与收集槽布局异常 ' + JSON.stringify({ board, tray }));
            return { routes: routes.length, overlays: overlays.length };
        }, { capsule, gesture });
        assert.equal(checked.routes + checked.overlays, 26);
        await page.waitForTimeout(400);
        await page.screenshot({ path: path.join(__dirname, '../temp', 'adaptive-board-' + width + 'x' + height + '.jpg') });
        await page.setViewportSize({ width, height: height + 100 });
        await page.waitForFunction(() => {
            const app = getApp();
            return Math.abs(app.screen.root.getComponent(cc.UITransform).height - 375 * innerHeight / innerWidth) < 2;
        });
        console.log(width + '×' + height, checked, '对局切换窗口高度通过');
    } finally { await page.close(); }
}

(async () => {
    const server = await serveBuild();
    const browser = await chromium.launch({ executablePath: process.env.COOKING_BROWSER || undefined,
        args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
    try {
        for (const phone of [[393,884,88,32], [320,568,54,16], [414,1000,64,34]])
            await checkPhone(browser, server.address, ...phone);
    } finally { await browser.close(); server.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });

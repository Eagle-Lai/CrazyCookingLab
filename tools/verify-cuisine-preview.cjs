const fs = require('node:fs');
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require(process.env.COOKING_PLAYWRIGHT || 'playwright');
const { serveBuild } = require('./serve-web-build.cjs');
const base = 'assets/resources/config';
const read = filename => JSON.parse(fs.readFileSync(filename, 'utf8'));
const tables = Object.fromEntries(fs.readdirSync(base).filter(name => name.endsWith('.json')).map(name => [
    path.basename(name, '.json'), read(path.join(base, name)),
]));
const legacy = [...new Set(['Ingredient', 'Dish', 'Tool'].flatMap(name => tables[name].map(row => row.iconKey)))];
const dimensions = Object.fromEntries(read('config/luban/json/DOC/ArtSource.json').map(row => {
    const file = fs.readFileSync(row.targetPath);
    return [row.artId, [file.readUInt32BE(16), file.readUInt32BE(20)]];
}));

async function run() {
    const hosted = process.argv[2] === '--build' ? await serveBuild() : null;
    let browser;
    try {
        browser = await chromium.launch({ executablePath: process.env.COOKING_BROWSER || undefined,
            args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
        const page = await browser.newPage({ viewport: { width: 393, height: 852 }, isMobile: true, hasTouch: true });
        page.on('pageerror', error => console.error(error));
        page.on('console', message => { if (message.type() === 'error') console.error(message.text()); });
        await page.goto(hosted?.address ?? process.argv[2] ?? 'http://localhost:7456/',
            { waitUntil: 'domcontentloaded', timeout: 90000 });
        await page.waitForFunction(() => Boolean(window.cc?.director?.getScene() || window.System?.import));
        await page.evaluate(async () => { window.cc ??= await System.import('cc'); });
        await page.waitForFunction(() => {
            const app = cc.director.getScene()?.getChildByName('Canvas')?.getComponent('LabApp');
            if (app?.page?.id === 'UI29') throw Error(app.errorMessage);
            return app?.page?.id === 'UI02';
        }, null, { timeout: 60000 });
        const bootMs = Math.round(await page.evaluate(() => performance.now()));
        const result = await page.evaluate(async ({ names, rows, dimensions, legacy }) => {
            const started = performance.now();
            const app = cc.director.getScene().getChildByName('Canvas').getComponent('LabApp');
            const bundle = name => new Promise((ok, fail) => cc.assetManager.loadBundle(name, (error, b) => error ? fail(error) : ok(b)));
            const load = (b, key, type) => new Promise((ok, fail) => b.load(key, type, (error, value) => error ? fail(error) : ok(value)));
            const tables = Object.fromEntries(await Promise.all(names.map(async name =>
                [name, (await load(cc.resources, 'config/' + name, cc.JsonAsset)).json])));
            const bundles = { resources: cc.resources, 'food-art': await bundle('food-art'), 'dish-art': await bundle('dish-art') };
            const verified = [];
            const errors = [];
            for (let offset = 0; offset < rows.length; offset += 10) {
                await Promise.all(rows.slice(offset, offset + 10).map(async row => {
                    try {
                        const direct = await load(bundles[row.bundle], row.loadKey, cc.SpriteFrame);
                        const frame = await app.kit.frame(row.liveKey || row.plannedKey);
                        const [width, height] = dimensions[row.artId];
                        if (!(frame instanceof cc.SpriteFrame) || direct !== frame || !frame.texture ||
                            frame.originalSize.width !== width || frame.originalSize.height !== height)
                            throw Error('SpriteFrame, binding or dimensions');
                        verified.push(row.artId);
                    } catch (error) { errors.push([row.artId, row.bundle, row.loadKey, error.message]); }
                }));
            }
            for (const key of legacy) assertFrame(await app.kit.frame(key), key);
            function assertFrame(frame, key) {
                if (!(frame instanceof cc.SpriteFrame)) throw Error(key);
            }
            return { tables, verified, errors, durationMs: Math.round(performance.now() - started) };
        }, { names: Object.keys(tables), rows: tables.Art, dimensions, legacy });
        assert.deepEqual(result.tables, tables);
        assert.deepEqual(result.errors, []);
        assert.equal(result.verified.length, 570);
        const live = tables.Art.filter(row => row.liveKey).length;
        const evidence = { browser: browser.version(), url: page.url(), matchedTables: Object.keys(result.tables).length,
            live, legacy: legacy.length, bootMs, elapsedMs: result.durationMs, verified: result.verified };
        fs.mkdirSync('temp', { recursive: true });
        fs.writeFileSync('temp/cuisine-art-preview-results.json', JSON.stringify(evidence, null, 2));
        console.log(`Creator runtime: ${evidence.matchedTables} identical JSON tables; ${result.verified.length} new frames
          (${live} active keys), ${legacy.length} compatibility frames, home ${bootMs} ms, art probe ${result.durationMs} ms, Chromium ${browser.version()}.`);
    } finally {
        await browser?.close();
        hosted?.close();
    }
}
run().catch(error => { console.error(error); process.exitCode = 1; });

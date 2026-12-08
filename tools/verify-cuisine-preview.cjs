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
// The source-side index is independent of the bundle being tested. An index change
// must also be reviewed against the accepted contact-sheet layout.
const indexText = fs.readFileSync('assets/scripts/ui/FoodPhotoIndex.ts', 'utf8');
const cells = {};
const layout = [];
for (const line of indexText.split('\n').filter(line => line.trim().startsWith('["'))) {
    const [sheet, columns, rows, ids] = JSON.parse(line.trim().replace(/,$/, ''));
    layout.push([sheet, columns, rows, ids]);
    ids.split(' ').forEach((id, i) => {
        const key = sheet.split('/')[0] + '/art_' + id;
        assert.ok(!cells[key], key);
        cells[key] = { sheet, columns, rows, i };
    });
}
// Accepted row-major contact sheets. Review the changed cells before updating this baseline.
assert.equal(require('node:crypto').createHash('sha256').update(JSON.stringify(layout)).digest('hex'),
    'd8aaf1d392b7f69f8f3fee5bed3281f3f24f58bb1e962ca2a3304e9c01af4639', 'photo atlas layout changed');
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
        const result = await page.evaluate(async ({ names, rows, dimensions, legacy, cells }) => {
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
            const photos = rows.filter(row => ['food-art', 'dish-art'].includes(row.bundle));
            for (const row of photos) {
                for (const aspect of [1.2, 2.05]) {
                    const shot = await app.kit.photography.frame(app.kit, row.liveKey, aspect);
                    assertFrame(shot, row.liveKey);
                    const cell = cells[row.liveKey];
                    if (!cell) throw Error('Missing photo cell ' + row.liveKey);
                    const atlas = await app.kit.frame(cell.sheet);
                    const cw = atlas.rect.width / cell.columns, ch = atlas.rect.height / cell.rows;
                    const x = atlas.rect.x + cell.i % cell.columns * cw + Math.floor((cw - shot.rect.width) / 2);
                    const y = atlas.rect.y + Math.floor(cell.i / cell.columns) * ch + Math.floor((ch - shot.rect.height) / 2);
                    if (shot.texture !== atlas.texture || shot.rect.x !== x || shot.rect.y !== y)
                        throw Error('Incorrect photograph cell ' + row.liveKey);
                    if (shot.name !== row.liveKey || Math.abs(shot.rect.width / shot.rect.height - aspect) > .025 ||
                        shot.rect.x < 0 || shot.rect.y < 0 || shot.rect.xMax > shot.texture.width || shot.rect.yMax > shot.texture.height)
                        throw Error('Invalid food photo crop: ' + row.label);
                }
            }
            for (const key of legacy) assertFrame(await app.kit.frame(key), key);
            function assertFrame(frame, key) {
                if (!(frame instanceof cc.SpriteFrame)) throw Error(key);
            }
            return { tables, verified, errors, photos: photos.length, durationMs: Math.round(performance.now() - started) };
        }, { names: Object.keys(tables), rows: tables.Art, dimensions, legacy, cells });
        assert.deepEqual(result.tables, tables);
        assert.deepEqual(result.errors, []);
        assert.equal(result.verified.length, tables.Art.length);
        assert.equal(result.photos, tables.Ingredient.length + tables.Dish.length);
        console.log(result.photos + ' food photographs verified at board and gallery aspect ratios.');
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

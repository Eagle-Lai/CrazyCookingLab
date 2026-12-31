// Rebuild the game photographs from the registered masters and the editorial contact sheets.
// Requires Node and sharp (npm install --no-save sharp, or supply the module through NODE_PATH).
const fs = require('node:fs/promises');
const path = require('node:path');
const sharp = require('sharp');
const root = path.resolve(__dirname, '..');
const stills = path.join(root, 'output/美食特写原图');
const masters = path.join(root, 'output/八大菜系_明亮日光美术资源_V1.1');
const art = require('../config/luban/json/DOC/ArtSource.json');
const items = [...require('../assets/resources/config/Ingredient.json'), ...require('../assets/resources/config/Dish.json')];
const byName = new Map(items.map(item => [item.name, item.artId]));
const authored = {
    'food/prepA': ['鲜青椒', '猪肉片', '蒜瓣', '炖牛肉'],
    'food/prepB': ['干椒', '糯米团', '米醋', '姜丝'],
    'food/prepC': ['葱花', '猪肉丝', '糖色', '糯米血粑'],
    'food/prepD': ['敲鱼片', '精制清汤', '火腿骨汤', '手打燕皮'],
    'dish/signatureA': ['辣椒炒肉', '油焖大虾', '虾饺', '东坡肉'],
    'dish/signatureB': ['麻婆豆腐', '松鼠鳜鱼', '徽州毛豆腐', '佛跳墙'],
    'dish/signatureC': ['剁椒鱼头', '腊味合蒸', '擂辣椒皮蛋', '木须肉'],
};
const sheets = [], used = new Set();
function register(key, columns, rows, ids) {
    for (const id of ids) {
        if (!id || used.has(id)) throw Error('Missing or duplicate art ID in ' + key);
        used.add(id);
    }
    sheets.push([key, columns, rows, ids.map(id => id.slice(4).toLowerCase()).join(' ')]);
}
function target(key) {
    const [group, name] = key.split('/');
    return path.join(root, 'assets/bundles', group === 'food' ? 'food-art' : 'dish-art', name + '.jpg');
}
async function plate(row, surface, width, height, prepared) {
    const subject = await sharp(path.join(masters, row.sourcePath)).trim().png().toBuffer();
    const { width: sw, height: sh } = await sharp(subject).metadata();
    const scale = prepared ? Math.min(width * 1.02 / sw, height * 1.04 / sh) :
        Math.min(width * 1.12 / sw, height * 1.30 / sh);
    const w = Math.round(sw * scale), h = Math.round(sh * scale);
    const x = Math.round((width - w) / 2), y = Math.round((height - h) * .43);
    // Composite on a larger canvas, then crop once. Bowls may naturally continue past the edge.
    const pad = Math.ceil(Math.max(width, height) * .25);
    const food = await sharp(subject).resize(w, h).modulate({ saturation: 1.07 }).sharpen(.6).png().toBuffer();
    const shadowW = Math.max(1, Math.round(w * .96)), shadowH = Math.max(1, Math.round(h * .27));
    const contact = await sharp(path.join(stills, 'contactShadow.png')).resize(shadowW, shadowH, { fit: 'fill' }).png().toBuffer();
    const scene = await sharp({ create: { width: width + pad * 2, height: height + pad * 2, channels: 3, background: '#30261c' } })
        .composite([
            { input: surface, left: pad, top: pad },
            { input: contact, left: pad + x + Math.round(w * .05), top: pad + y + Math.round(h * .74) },
            { input: food, left: pad + x, top: pad + y },
        ]).png().toBuffer();
    return sharp(scene).extract({ left: pad, top: pad, width, height }).png().toBuffer();
}
async function run() {
    for (const [key, names] of Object.entries(authored)) {
        const name = key.split('/')[1];
        await sharp(path.join(stills, name + '.jpg')).resize(key.startsWith('food/') ? 1152 : 1440)
            .jpeg({ quality: 84, mozjpeg: true }).toFile(target(key));
        register(key, 2, 2, names.map(name => byName.get(name)));
    }
    for (const group of ['food', 'dish']) {
        const prepared = group === 'food', width = prepared ? 240 : 360, height = width * 2 / 3;
        const folder = prepared ? 'food-art' : 'dish-art';
        const source = art.filter(row => row.targetPath.includes('/' + folder + '/') && row.category !== '挑战料理' && !used.has(row.artId));
        const table = path.join(stills, prepared ? 'stone.jpg' : 'elm.jpg');
        const { width: tableW, height: tableH } = await sharp(table).metadata();
        const surfaces = await Promise.all([0, .5, 1].map(position => {
            const w = Math.round(tableW * .72), h = Math.round(tableH * .72);
            return sharp(table).extract({ left: Math.round((tableW - w) * position),
                top: Math.round((tableH - h) * (1 - position)), width: w, height: h })
                .resize(width, height).blur(prepared ? .8 : 1.1).png().toBuffer();
        }));
        const columns = 4, count = 16;
        for (let i = 0; i < source.length; i += count) {
            const batch = source.slice(i, i + count), rows = Math.ceil(batch.length / columns);
            const key = group + '/menu' + String(1 + i / count).padStart(2, '0');
            const cells = await Promise.all(batch.map(async (row, j) => ({
                input: await plate(row, surfaces[parseInt(row.artId.slice(-2), 16) % surfaces.length], width, height, prepared),
                left: (j % columns) * width, top: Math.floor(j / columns) * height,
            })));
            await sharp({ create: { width: columns * width, height: rows * height, channels: 3, background: '#30261c' } })
                .composite(cells).jpeg({ quality: prepared ? 66 : 69, mozjpeg: true }).toFile(target(key));
            register(key, columns, rows, batch.map(row => row.artId));
        }
    }
    const challenge = art.filter(row => row.category === '挑战料理');
    for (let offset = 0; offset < challenge.length; offset += 16) {
        const batch = challenge.slice(offset, offset + 16);
        const rows = Math.ceil(batch.length / 4);
        const key = 'dish/darkMenu' + (offset ? String(1 + offset / 16) : '');
        const cells = batch.map((row, i) => ({ input: path.join(masters, row.sourcePath),
            left: i % 4 * 384, top: Math.floor(i / 4) * 256 }));
        await sharp({ create: { width: 1536, height: rows * 256, channels: 3, background: '#30261c' } })
            .composite(cells).jpeg({ quality: offset ? 73 : 83 }).toFile(target(key));
        register(key, 4, rows, batch.map(row => row.artId));
    }
    if (used.size !== items.length || items.some(item => !used.has(item.artId))) throw Error('Incomplete food photography index');
    const index = '// Generated by tools/import-food-photos.cjs. Cells are in row-major order.\n' +
        'export const photoSheets: [string, number, number, string][] = [\n' +
        sheets.map(row => '    ' + JSON.stringify(row)).join(',\n') + ',\n];\n';
    await fs.writeFile(path.join(root, 'assets/scripts/ui/FoodPhotoIndex.ts'), index);
    console.log(used.size + ' food portraits in ' + sheets.length + ' sheets.');
}
run().catch(error => { console.error(error); process.exitCode = 1; });

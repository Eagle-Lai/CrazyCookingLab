import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const dependencyDir = process.env.LUBAN_ARTIFACT_NODE_MODULES;
const artifactTool = dependencyDir
    ? pathToFileURL(createRequire(path.join(dependencyDir, '..', 'resolve.cjs'))
        .resolve('@oai/artifact-tool')).href
    : '@oai/artifact-tool';
const { SpreadsheetFile, Workbook } = await import(artifactTool);

const [payloadFile, outputDir] = process.argv.slice(2);
const tables = JSON.parse(await fs.readFile(payloadFile, 'utf8'));
await fs.mkdir(outputDir, { recursive: true });

for (const { name, sheet: title, rows } of tables) {
    const workbook = Workbook.create();
    const sheet = workbook.worksheets.add(title);
    const columns = rows[0].length;
    sheet.showGridLines = false;
    sheet.freezePanes.freezeRows(3);

    for (let start = 0; start < rows.length; start += 1000) {
        const block = rows.slice(start, start + 1000);
        sheet.getRangeByIndexes(start, 0, block.length, columns).values = block;
    }

    const headings = sheet.getRangeByIndexes(0, 0, 1, columns);
    headings.format.fill = '#23435A';
    headings.format.font.color = '#FFFFFF';
    headings.format.font.bold = true;
    headings.format.rowHeight = 22;
    const descriptions = sheet.getRangeByIndexes(1, 0, 2, columns);
    descriptions.format.fill = '#E8EFF3';
    descriptions.format.wrapText = true;
    descriptions.format.rowHeight = 32;

    for (let column = 0; column < columns; column++) {
        const sample = rows.slice(0, 30).map(row => String(row[column] ?? ''));
        const width = Math.max(...sample.map(value => value.replace(/[^\x00-\x7F]/g, 'aa').length));
        sheet.getRangeByIndexes(0, column, 1, 1).format.columnWidth = Math.min(55, Math.max(13, width + 3));
    }

    const file = await SpreadsheetFile.exportXlsx(workbook);
    await file.save(path.join(outputDir, `${name}.xlsx`));
    console.log(`Excel: ${name}, ${rows.length - 3} records`);
}

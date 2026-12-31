import { Rect, Size, SpriteFrame } from 'cc';
import type { Kit } from './Kit';
import { photoSheets } from './FoodPhotoIndex';

interface PhotoCell { sheet: string; column: number; row: number; columns: number; rows: number; }
const cells = new Map<string, PhotoCell>();
for (const [sheet, columns, rows, ids] of photoSheets) {
    const group = sheet.split('/')[0];
    ids.split(' ').forEach((id, i) => cells.set(group + '/art_' + id, {
        sheet, columns, rows, column: i % columns, row: Math.floor(i / columns),
    }));
}

export class FoodPhotography {
    private readonly crops = new Map<string, SpriteFrame>();

    async frame(kit: Kit, key: string, aspect: number): Promise<SpriteFrame | null> {
        const cell = cells.get(key);
        const sheet = await kit.frame(cell?.sheet ?? key);
        if (!sheet) return null;
        const cellWidth = sheet.rect.width / (cell?.columns ?? 1), cellHeight = sheet.rect.height / (cell?.rows ?? 1);
        // Crop inside this photograph. The one-texel inset prevents neighbouring photos bleeding into its edge.
        const w = Math.min(cellWidth - 2, Math.max(1, Math.round((cellHeight - 2) * aspect)));
        const h = Math.min(cellHeight - 2, Math.max(1, Math.round(w / aspect)));
        const cropKey = key + '/' + w + 'x' + h;
        let crop = this.crops.get(cropKey);
        if (!crop) {
            const x = sheet.rect.x + (cell?.column ?? 0) * cellWidth + Math.floor((cellWidth - w) / 2);
            const y = sheet.rect.y + (cell?.row ?? 0) * cellHeight + Math.floor((cellHeight - h) / 2);
            crop = new SpriteFrame();
            crop.reset({ texture: sheet.texture, rect: new Rect(x, y, w, h), originalSize: new Size(w, h) });
            crop.packable = false;
            crop.name = key;
            this.crops.set(cropKey, crop);
        }
        return crop;
    }

    destroy(): void {
        for (const frame of this.crops.values()) frame.destroy();
        this.crops.clear();
    }
}

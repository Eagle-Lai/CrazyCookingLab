import type { Item } from '../domain/Recipes';

// All distances in the deal are measured between face centers. Preserve the full
// starting footprint when tiles are collected so every reveal happens in place.
export function servingLayout(board: Item[], session: string, width: number, height: number, units: number) {
    const xs = board.map(t => t.x), ys = board.map(t => t.y);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    let seed = 2166136261;
    for (const char of session) seed = Math.imul(seed ^ char.charCodeAt(0), 16777619);
    const flipX = seed & 1 ? -1 : 1, flipY = seed & 2 ? -1 : 1;
    const pitch = 1.04;
    const side = Math.min((width - 24) / 4, (height - 6) / (1.08 + pitch * (maxY - minY) / units),
        (width - 6) / (1.08 + pitch * (maxX - minX) / units));
    const pose = (item: Item) => {
        let hash = seed;
        for (const char of item.instanceId) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
        const angle = ((hash >>> 9) % 1001 - 500) / 100;
        const radians = angle * Math.PI / 180;
        const cx = width / 2 + flipX * (item.x - (minX + maxX) / 2) * pitch * side / units;
        const cy = height / 2 + flipY * (item.y - (minY + maxY) / 2) * pitch * side / units;
        return { angle, x: cx - side / 2 * (Math.cos(radians) + Math.sin(radians)),
            y: cy - side / 2 * (Math.cos(radians) - Math.sin(radians)) };
    };
    return { side, pose };
}

import { phrase } from './Language';
import type { Config, Recipe } from '../domain/Config';

export interface IngredientLine { itemId?: string; text: string; depth: number; alternatives: string; }

export function ingredients(config: Config, recipe: Recipe): { lines: IngredientLine[]; baseIds: string[] } {
    const lines: IngredientLine[] = [];
    const baseIds = new Set<string>();
    const visit = (current: Recipe, depth: number, path: Set<string>) => {
        if (path.has(current.recipeId)) return;
        const visited = new Set(path).add(current.recipeId);
        for (const slot of config.slots.get(current.recipeId)) {
            const exact = slot.selectorType === 'ID' ? config.items.get(slot.selector) : undefined;
            const alternatives = slot.selectorType === 'TAG' ? config.baseIngredients.filter(item =>
                config.itemTags.get(item.id)?.has(slot.selector) && item.canBeRecipeInput &&
                !current.forbiddenTags.some(tag => config.itemTags.get(item.id)?.has(tag))).map(item => item.id) : [];
            const states = [
                ...slot.requiredStates.map(id => phrase('需{0}', config.states.get(id).name)),
                ...slot.forbiddenStates.map(id => phrase('禁{0}', config.states.get(id).name)),
            ];
            const options = Array.from(new Set([...slot.alternativeIds, ...alternatives]));
            const prep = exact && config.recipesByDish.get(exact.id);
            lines.push({ depth, itemId: exact?.id,
                text: (exact?.name ?? config.tags.get(slot.selector).name) + ' × ' + slot.count +
                    (states.length ? ' · ' + states.join('、') : '') + (prep ? ' · 先确认制成' : ''),
                alternatives: options.map(id => config.item(id).name).join('、'),
            });
            for (const id of [exact?.id, ...options]) if (config.isBase(id)) baseIds.add(id);
            if (prep) visit(prep, depth + 1, visited);
        }
    };
    visit(recipe, 0, new Set());
    return { lines, baseIds: Array.from(baseIds) };
}

export const collectionNames = { FORMAL: '八大菜系', PREP: '备料', ODD: '趣作', DARK: '挑战料理' };
export const trialCaptions: Record<string, string> = {
    LAB_01: '研究员试作，一碗能闻到茶香的豆花。',
    LAB_02: '本周试吃，一口先脆后甜。',
};

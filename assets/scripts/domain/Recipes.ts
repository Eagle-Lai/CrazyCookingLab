import { Config, Recipe, Slot } from './Config';

export interface Item {
    instanceId: string; configId: string; stateIds: string[]; sequence: number;
    layer: number; x: number; y: number; blockedBy: string[]; locked: boolean; protected: boolean;
    ingredientFrom?: string;
    removed: boolean; freeze?: number; guard?: number;
}
export interface Candidate {
    id: string; recipeId: string; instanceIds: string[]; revision: number;
    kind: 'EXACT' | 'ALTERNATIVE' | 'ATTRIBUTE';
}

export function subsets<T>(items: T[], size: number): T[][] {
    const result: T[][] = [];
    function visit(start: number, picked: T[]): void {
        if (picked.length === size) {
            result.push(picked);
            return;
        }
        for (let i = start; i <= items.length - (size - picked.length); i++) visit(i + 1, [...picked, items[i]]);
    }
    visit(0, []);
    return result;
}

export class Recipes {
    private readonly exact = new Map<string, Recipe[]>();
    private readonly bySize = new Map<number, Recipe[]>();

    constructor(readonly config: Config) {
        for (const recipe of config.recipes.values()) {
            if (!recipe.enabled) continue;
            const list = this.bySize.get(recipe.inputCount) ?? [];
            const slots = config.slots.get(recipe.recipeId);
            if (slots.every(s => s.selectorType === 'ID' && !s.alternativeIds.length)) {
                const key = JSON.stringify(slots.flatMap(s => Array(s.count).fill(s.selector)).sort());
                const bucket = this.exact.get(key) ?? [];
                bucket.push(recipe);
                this.exact.set(key, bucket);
            } else list.push(recipe);
            this.bySize.set(recipe.inputCount, list);
        }
    }

    legal(item: Item): boolean {
        const data = this.config.item(item.configId);
        return !item.removed && !item.locked && data.enabled !== false &&
            item.stateIds.every(id => this.config.states.get(id)?.allowRecipe);
    }

    triple(tray: Item[]): Item[] {
        const groups = new Map<string, Item[]>();
        const count = this.config.number('tripleCount');
        for (const item of tray) {
            const cfg = this.config.item(item.configId);
            if (!this.legal(item) || !cfg.canTripleMatch ||
                (cfg.itemType === 'DISH' && !this.config.enabled('dishCanTriple'))) continue;
            const states = item.stateIds.filter(id => this.config.states.get(id)?.inMatchKey).sort();
            const key = JSON.stringify([item.configId, states]);
            const group = groups.get(key) ?? [];
            group.push(item);
            groups.set(key, group);
        }
        for (const group of groups.values()) if (group.length >= count) return group.slice(0, count);
        return [];
    }

    scan(tray: Item[], revision: number): Candidate[] {
        const items = tray.filter(item => this.legal(item) && this.config.item(item.configId).canBeRecipeInput);
        const candidates: Candidate[] = [];
        for (const [size, recipes] of this.bySize) {
            for (const selected of subsets(items, size)) {
                const matches: Candidate[] = [];
                const instanceIds = selected.map(item => item.instanceId);
                const key = JSON.stringify(selected.map(item => item.configId).sort());
                for (const recipe of [...(this.exact.get(key) ?? []), ...recipes]) {
                    const kind = this.allocate(recipe, selected);
                    if (kind) matches.push({ id: JSON.stringify([recipe.recipeId, instanceIds]),
                        recipeId: recipe.recipeId, instanceIds, revision, kind });
                }
                const fixed = matches.some(match => match.kind !== 'ATTRIBUTE');
                candidates.push(...matches.filter(match => !fixed || match.kind !== 'ATTRIBUTE'));
            }
        }
        const order = new Map(tray.map((item, i) => [item.instanceId, i]));
        return candidates.sort((a, b) => {
            const rank = this.config.recipes.get(b.recipeId).priority - this.config.recipes.get(a.recipeId).priority ||
                a.recipeId.localeCompare(b.recipeId);
            if (rank) return rank;
            for (let i = 0; i < a.instanceIds.length; i++) {
                const delta = order.get(a.instanceIds[i]) - order.get(b.instanceIds[i]);
                if (delta) return delta;
            }
            return 0;
        });
    }

    allocate(recipe: Recipe, items: Item[]): Candidate['kind'] | null {
        if (items.length !== recipe.inputCount || new Set(items.map(item => item.instanceId)).size !== items.length ||
            items.some(item => !this.legal(item) || !this.config.item(item.configId).canBeRecipeInput ||
                recipe.forbiddenTags.some(tag => this.config.itemTags.get(item.configId)?.has(tag)))) return null;
        const slots: Slot[] = [];
        for (const slot of this.config.slots.get(recipe.recipeId)) {
            for (let i = 0; i < slot.count; i++) slots.push(slot);
        }
        const attribute = slots.some(slot => slot.selectorType === 'TAG');
        const hasAssignment = (allowAlternatives: boolean): boolean => {
            function assign(options: number[][], i: number, used: number): boolean {
                if (i === options.length) return true;
                return options[i].some(bit => !(bit & used) && assign(options, i + 1, used | bit));
            }
            const options = slots.map(slot => items.flatMap((item, i) =>
                this.accepts(slot, item, allowAlternatives) ? [1 << i] : [])).sort((a, b) => a.length - b.length);
            return assign(options, 0, 0);
        };
        if (hasAssignment(false)) return attribute ? 'ATTRIBUTE' : 'EXACT';
        if (hasAssignment(true)) return attribute ? 'ATTRIBUTE' : 'ALTERNATIVE';
        return null;
    }

    accepts(slot: Slot, item: Item, allowAlternatives = true): boolean {
        if (slot.requiredStates.some(id => !item.stateIds.includes(id)) ||
            slot.forbiddenStates.some(id => item.stateIds.includes(id))) return false;
        if (slot.selectorType === 'TAG') return !!this.config.itemTags.get(item.configId)?.has(slot.selector);
        return slot.selector === item.configId || (allowAlternatives && slot.alternativeIds.includes(item.configId));
    }
}


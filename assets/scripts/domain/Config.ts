import { validateMechanism } from './Mechanics';
import { requireConfig } from './Validation';
export { requireConfig } from './Validation';

export const TABLES = [
    'GlobalSetting', 'Ingredient', 'Tag', 'IngredientTag', 'State', 'StateTransition',
    'Dish', 'NormalRecipe', 'OddRecipe', 'DarkRecipe', 'RecipeInput', 'ConflictRule',
    'IngredientInteraction', 'DishEffect', 'Tool', 'LevelMechanism', 'Level',
    'LevelObjective', 'BoardInstance',
] as const;

export type TableName = typeof TABLES[number];
export type Category = 'NORMAL' | 'ODD' | 'DARK';
export interface ItemConfig {
    id: string; name: string; itemType: 'INGREDIENT' | 'DISH'; category: string;
    defaultStates: string[]; canTripleMatch: boolean; canBeRecipeInput: boolean; iconKey: string;
    enabled?: boolean; unlockLevel?: number; effectIds?: string[]; score?: number; recipeId?: string; rarity?: string;
}
export interface Recipe {
    recipeId: string; outputDishId: string; name: string; category: Category; inputCount: number;
    priority: number; isHidden: boolean; hiddenHint: string | null; outputCount: number;
    forbiddenTags: string[]; effectIds: string[]; enabled: boolean;
}
export interface Slot {
    recipeId: string; slotIndex: number; selectorType: 'ID' | 'TAG'; selector: string;
    alternativeIds: string[]; count: number; requiredStates: string[]; forbiddenStates: string[];
}
export interface ItemSeed {
    instanceId: string; configId: string; layer: number; x: number; y: number; blockedBy: string[];
    stateIds: string[]; locked: boolean; protected: boolean;
}
export interface Level {
    levelId: string; sortIndex: number; name: string; trayCapacity: number; boardMode: string;
    mechanismIds: string[]; moveLimit: number; timeLimitSeconds: number; requireBoardEmpty: boolean;
    seed: number; boardItemCount: number; toolStocks: Record<string, number>; ingredientPool: string[];
    status: string;
}
export interface Objective {
    objectiveId: string; levelId: string; type: 'CLEAR_ITEM' | 'CRAFT_DISH' | 'CRAFT_DARK_DISH' |
        'COLLECT_ITEM' | 'CHAIN_CRAFT' | 'CLEAR_BOARD' | 'STATE_GOAL';
    targetId: string | null; count: number; required: boolean; eventTypes: string[]; description: string;
}
export interface StateConfig {
    stateId: string; name: string; description: string; exclusiveGroup: string;
    allowBoardClick: boolean; allowRecipe: boolean; inMatchKey: boolean;
}
export interface Effect {
    effectId: string; name: string; effectType: string; targetMode: string; params: Record<string, any>;
    triggerTypes: string[]; maxTriggerPerLevel: number;
}
export interface Tool {
    toolId: string; name: string; iconKey: string; effectId: string; targetMode: string; maxUsePerLevel: number;
    initialStock: number; consumeOnSuccess: boolean; precondition: string;
}
export interface Interaction {
    interactionId: string; name: string; sourceId: string; targetId: string; effectId: string | null;
    actionType: string; trigger: string; consumesInput: boolean; maxUsePerPair: number;
    blockedStates: string[]; feedback: string;
}
export interface Mechanism {
    mechanismId: string; name: string; handlerKey: string; handlerContract: string; trigger: string;
    status: string; params: Record<string, any>;
}
interface Transition {
    fromState: string; toState: string; trigger: string; effectId: string; targetScope: string;
}
interface TagConfig { tagId: string; name: string; recipeSelectable: boolean; }

function index<T>(rows: T[], key: keyof T): Map<string, T> {
    const result = new Map<string, T>();
    for (const row of rows) {
        const id = row[key] as string;
        requireConfig(typeof id === 'string' && id && !result.has(id), '无效或重复的配置主键 ' + id);
        result.set(id, row);
    }
    return result;
}

function group<T>(rows: T[], key: keyof T): Map<string, T[]> {
    const result = new Map<string, T[]>();
    for (const row of rows) {
        const id = row[key] as string;
        const values = result.get(id) ?? [];
        values.push(row);
        result.set(id, values);
    }
    return result;
}

export class Config {
    readonly version: string;
    readonly items: Map<string, ItemConfig>;
    readonly tags: Map<string, TagConfig>;
    readonly itemTags = new Map<string, Set<string>>();
    readonly states: Map<string, StateConfig>;
    readonly recipes: Map<string, Recipe>;
    readonly slots: Map<string, Slot[]>;
    readonly rules: Map<string, { ruleId: string; decision: string; order: number }>;
    readonly effects: Map<string, Effect>;
    readonly transitions: Map<string, Transition[]>;
    readonly tools: Map<string, Tool>;
    readonly mechanisms: Map<string, Mechanism>;
    readonly interactions: Interaction[];
    readonly levels: Level[];
    readonly levelIndex: Map<string, Level>;
    readonly objectives: Map<string, Objective[]>;
    readonly seeds: Map<string, ItemSeed[]>;
    private readonly global: Map<string, { key: string; value: unknown }>;

    constructor(tables: Record<TableName, unknown[]>) {
        for (const name of TABLES) requireConfig(Array.isArray(tables[name]), '缺少配置表 ' + name);
        const data = tables as Record<TableName, any[]>;
        const json = JSON.stringify(TABLES.map(name => tables[name]));
        let hash = 2166136261;
        for (let i = 0; i < json.length; i++) hash = Math.imul(hash ^ json.charCodeAt(i), 16777619);
        this.version = 'V1.0-' + (hash >>> 0).toString(16);
        this.global = index(data.GlobalSetting, 'key');
        this.items = index([...data.Ingredient, ...data.Dish], 'id');
        this.tags = index(data.Tag, 'tagId');
        this.states = index(data.State, 'stateId');
        this.recipes = index([...data.NormalRecipe, ...data.OddRecipe, ...data.DarkRecipe], 'recipeId');
        this.slots = group(data.RecipeInput, 'recipeId');
        this.rules = index(data.ConflictRule, 'ruleId');
        this.effects = index(data.DishEffect, 'effectId');
        this.transitions = group(data.StateTransition, 'effectId');
        this.tools = index(data.Tool, 'toolId');
        this.mechanisms = index(data.LevelMechanism, 'mechanismId');
        this.interactions = Array.from(index<Interaction>(data.IngredientInteraction, 'interactionId').values());
        this.levelIndex = index(data.Level, 'levelId');
        this.levels = Array.from(this.levelIndex.values())
            .filter(level => !['DISABLED', 'DRAFT', 'ARCHIVED'].includes(level.status))
            .sort((a, b) => a.sortIndex - b.sortIndex);
        this.objectives = group(data.LevelObjective, 'levelId');
        this.seeds = group(data.BoardInstance, 'levelId');
        for (const link of data.IngredientTag) {
            requireConfig(this.items.has(link.ingredientId) && this.tags.has(link.tagId), '食材标签引用错误');
            const tags = this.itemTags.get(link.ingredientId) ?? new Set<string>();
            tags.add(link.tagId);
            this.itemTags.set(link.ingredientId, tags);
        }
        this.validate();
    }

    number(key: string): number {
        const value = this.global.get(key)?.value;
        requireConfig(typeof value === 'number' && Number.isFinite(value), '无效的全局数值 ' + key);
        return value;
    }

    enabled(key: string): boolean {
        const value = this.global.get(key)?.value;
        requireConfig(typeof value === 'boolean', '无效的全局开关 ' + key);
        return value;
    }

    item(id: string): ItemConfig {
        const item = this.items.get(id);
        requireConfig(item, '未知物品 ' + id);
        return item;
    }

    validateStates(ids: string[]): void {
        const groups = new Set<string>();
        for (const id of ids) {
            const state = this.states.get(id);
            requireConfig(state && !groups.has(state.exclusiveGroup), '无效或互斥的状态 ' + id);
            groups.add(state.exclusiveGroup);
        }
    }

    validateBoard(items: ItemSeed[]): void {
        const byId = index(items, 'instanceId');
        for (const item of items) {
            this.item(item.configId);
            this.validateStates(item.stateIds);
            requireConfig(Number.isFinite(item.x) && Number.isFinite(item.y) && Number.isInteger(item.layer),
                '无效棋盘坐标 ' + item.instanceId);
            for (const blocker of item.blockedBy) {
                const upper = byId.get(blocker);
                requireConfig(upper && upper.layer > item.layer, '无效遮挡关系 ' + item.instanceId + ' → ' + blocker);
            }
        }
    }

    private validate(): void {
        for (const key of ['trayCapacity', 'maxTrayCapacity', 'tripleCount', 'minRecipeInputs',
            'maxRecipeInputs', 'maxChainDepth', 'maxEventsPerAction', 'moveCost', 'pairMaxPerInstance', 'prepSwipeMoveRefund']) {
            requireConfig(Number.isInteger(this.number(key)) && this.number(key) >= 0, '无效全局配置 ' + key);
        }
        this.enabled('prepSwipeEnabled');
        requireConfig(this.number('prepSwipeMoveRefund') <= this.number('moveCost'), '连划返步不能超过单步消耗');
        requireConfig(this.levels.length && this.number('tripleCount') >= 2 &&
            this.number('minRecipeInputs') >= 2 && this.number('maxRecipeInputs') >= this.number('minRecipeInputs') &&
            this.number('trayCapacity') >= 1 && this.number('trayCapacity') <= this.number('maxTrayCapacity'),
            '全局规则或可用关卡无效');
        for (const item of this.items.values()) {
            this.validateStates(item.defaultStates);
            requireConfig((item.effectIds ?? []).every(id => this.effects.has(id)), '物品效果引用错误 ' + item.id);
            if (item.itemType === 'DISH') requireConfig(this.recipes.get(item.recipeId)?.outputDishId === item.id,
                '料理配方引用错误 ' + item.id);
        }
        for (const id of this.slots.keys()) requireConfig(this.recipes.has(id), '孤立的配方输入 ' + id);
        for (const recipe of this.recipes.values()) {
            const slots = this.slots.get(recipe.recipeId) ?? [];
            slots.sort((a, b) => a.slotIndex - b.slotIndex);
            requireConfig(slots.reduce((sum, slot) => sum + slot.count, 0) === recipe.inputCount &&
                recipe.inputCount >= this.number('minRecipeInputs') && recipe.inputCount <= this.number('maxRecipeInputs') &&
                recipe.outputCount === 1 && this.item(recipe.outputDishId).recipeId === recipe.recipeId &&
                recipe.effectIds.every(id => this.effects.has(id)) && recipe.forbiddenTags.every(id => this.tags.has(id)),
                '配方配置无效 ' + recipe.recipeId);
            slots.forEach((slot, i) => {
                requireConfig(slot.slotIndex === i + 1 && Number.isInteger(slot.count) && slot.count > 0 &&
                    (slot.selectorType === 'TAG' ? this.tags.get(slot.selector)?.recipeSelectable :
                        slot.selectorType === 'ID' && this.items.has(slot.selector)) &&
                    slot.alternativeIds.every(id => this.items.has(id)) &&
                    [...slot.requiredStates, ...slot.forbiddenStates].every(id => this.states.has(id)),
                    '配方输入无效 ' + recipe.recipeId);
            });
        }
        for (const [id, rows] of this.transitions) requireConfig(this.effects.has(id) && rows.every(row =>
            (row.fromState === '*' || this.states.has(row.fromState)) &&
            (row.toState === 'REMOVE' || this.states.has(row.toState))), '无效状态转换 ' + id);
        for (const tool of this.tools.values()) requireConfig(this.effects.has(tool.effectId), '道具效果引用错误 ' + tool.toolId);
        for (const pair of this.interactions) requireConfig(this.items.has(pair.sourceId) && this.items.has(pair.targetId) &&
            (!pair.effectId || this.effects.has(pair.effectId)) && pair.blockedStates.every(id => this.states.has(id)),
            '食材交互引用错误 ' + pair.interactionId);
        for (const level of this.levels) {
            const seeds = this.seeds.get(level.levelId) ?? [];
            requireConfig(seeds.length === level.boardItemCount && level.trayCapacity > 0 &&
                level.trayCapacity <= this.number('maxTrayCapacity') &&
                level.mechanismIds.every(id => this.mechanisms.has(id)) &&
                Object.entries(level.toolStocks).every(([id, count]) => this.tools.has(id) && Number.isInteger(count) && count >= 0),
                '关卡配置无效 ' + level.levelId);
            this.validateBoard(seeds);
            for (const id of level.mechanismIds)
                validateMechanism(this, level, seeds, this.mechanisms.get(id));
            const goals = this.objectives.get(level.levelId) ?? [];
            index(goals, 'objectiveId');
            requireConfig(goals.length > 0 && goals.every(goal => goal.count > 0 &&
                (goal.type === 'CLEAR_BOARD' || goal.type === 'CHAIN_CRAFT' || this.items.has(goal.targetId))),
                '关卡目标无效 ' + level.levelId);
        }
    }
}


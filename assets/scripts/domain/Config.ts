import { validateMechanism } from './Mechanics';
import { requireConfig } from './Validation';
export { requireConfig } from './Validation';

export const LEGACY_TABLES = [
    'GlobalSetting', 'Ingredient', 'Tag', 'IngredientTag', 'State', 'StateTransition',
    'Dish', 'NormalRecipe', 'OddRecipe', 'DarkRecipe', 'RecipeInput', 'ConflictRule',
    'IngredientInteraction', 'DishEffect', 'Tool', 'LevelMechanism', 'Level',
    'LevelObjective', 'BoardInstance',
] as const;
export const TABLES = [...LEGACY_TABLES, 'Art', 'Cuisine', 'Route', 'Journal', 'MenuCard', 'Mode',
    'Backdrop', 'EventGoal', 'AlbumRule', 'CookbookChallenge', 'Localization'] as const;

export type TableName = typeof TABLES[number];
export type Category = 'NORMAL' | 'ODD' | 'DARK';
export type ModeId = 'MAIN' | 'LOCAL' | 'DARK';
export type Collection = 'BASE' | 'FORMAL' | 'PREP' | 'ODD' | 'DARK';
export interface Art {
    artId: string; label: string; bundle: 'resources' | 'food-art' | 'dish-art';
    plannedKey: string; loadKey: string; liveKey: string | null;
}
export interface Backdrop { id: string; artId: string; label: string; }
export interface Cuisine { id: string; name: string; sortIndex: number; sealArtId: string; sealCount: number; folioCount: number; }
export interface LocalRoute { id: string; cuisineId: string; name: string; sortIndex: number; featureLevelId: string | null; coverArtId: string; }
export interface Mode { id: ModeId; name: string; entry: string; }
export interface Journal {
    id: string; dishId: string; recipeId: string; rewardLevelId: string; unknownArtId: string; craftArtId: string;
    pageArtId: string; emblemArtId: string; riddle: string; clue: string; reveal: string;
    discoverEvent: 'CraftResolved'; rewardEvent: 'FirstLevelWin';
}
export interface MenuCard {
    dishId: string; cuisineId: string; tier: '日常家味' | '地方招牌' | '高端宴席'; discovery: '明单' | '寻艺';
    tierArtId: string; setting: string; feature: string; request: string; caption: string; description: string;
    relatedDishId: string | null; sourceIds: string[]; localVersion: string; tableScene: string;
    comparison: string; routeId: string | null;
}
export interface EventGoal { levelId: string; event: 'MatchResolved'; groups: number; handler: string; }
export interface AlbumRule { id: string; collection: 'FORMAL_RARE'; requiredCount: number; reward: string; }
export interface CookbookChallenge { levelId: string; dishIds: string[]; ingredientIds: string[]; }
export interface ItemConfig {
    id: string; name: string; itemType: 'INGREDIENT' | 'DISH'; category: string;
    defaultStates: string[]; canTripleMatch: boolean; canBeRecipeInput: boolean; iconKey: string;
    enabled?: boolean; unlockLevel?: number; effectIds?: string[]; score?: number; recipeId?: string; rarity?: string;
    artId?: string; acquisition?: 'BASE' | 'CONFIRM'; collection?: Collection; inspectText?: string; visualBrief?: string;
}
export const darkGroups = ['南北差异', '地方风味', '味道反差', '口感变化', '香气碰撞'] as const;
export type DarkGroup = typeof darkGroups[number];
export interface Recipe {
    darkGroup?: DarkGroup; originLabel?: string; tastingNote?: string; partnerDishId?: string | null;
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
    status: string; mode?: ModeId; cuisineId?: string | null; position?: number;
    orderText?: string; source?: string; routeId?: string | null; openAfter?: string | null; rewardJournalId?: string | null;
}
export interface Objective {
    objectiveId: string; levelId: string; type: 'CLEAR_ITEM' | 'CRAFT_DISH' | 'CRAFT_DARK_DISH' |
        'COLLECT_ITEM' | 'CHAIN_CRAFT' | 'CLEAR_BOARD' | 'STATE_GOAL';
    targetId: string | null; count: number; required: boolean; eventTypes: string[]; description: string; countMode?: 'CUMULATIVE';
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

function fingerprint(rows: unknown): string {
    const json = JSON.stringify(rows);
    let hash = 2166136261;
    for (let i = 0; i < json.length; i++) hash = Math.imul(hash ^ json.charCodeAt(i), 16777619);
    return (hash >>> 0).toString(16);
}

export class Config {
    readonly version: string;
    readonly contentVersion: 'V1.0' | 'V1.1';
    readonly contentFingerprint: string;
    readonly gridUnitsPerTile: number;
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
    readonly arts: Map<string, Art>;
    readonly backdrops: Map<string, Backdrop>;
    readonly cuisines: Map<string, Cuisine>;
    readonly routes: Map<string, LocalRoute>;
    readonly modes: Map<ModeId, Mode>;
    readonly journals: Map<string, Journal>;
    readonly journalsByDish: Map<string, Journal>;
    readonly journalsByLevel: Map<string, Journal>;
    readonly menu: Map<string, MenuCard>;
    readonly menuByCuisine: Map<string, MenuCard[]>;
    readonly eventGoals: Map<string, EventGoal>;
    readonly albumRules: Map<string, AlbumRule>;
    readonly levelsByMode: Map<string, Level[]>;
    readonly levelsByRoute: Map<string, Level[]>;
    readonly challengeByDish = new Map<string, Level>();
    readonly cookbookChallenges: Map<string, CookbookChallenge>;
    readonly recipesByDish: Map<string, Recipe>;
    readonly baseIngredients: ItemConfig[];
    private readonly global: Map<string, { key: string; value: unknown }>;

    constructor(tables: Partial<Record<TableName, unknown[]>>, legacyFixture = false) {
        const names = legacyFixture ? LEGACY_TABLES : TABLES;
        this.contentVersion = legacyFixture ? 'V1.0' : 'V1.1';
        for (const name of names) {
            requireConfig(Array.isArray(tables[name]), '缺少配置表 ' + name);
            tables[name].forEach((row, i) =>
                requireConfig(row && typeof row === 'object' && !Array.isArray(row), name + ' 无效记录 ' + (i + 1)));
        }
        const data = tables as Record<TableName, any[]>;
        this.contentFingerprint = fingerprint(names.map(name => data[name]));
        const presentation = new Set(['name', 'label', 'description', 'feedback', 'hiddenHint', 'iconKey', 'artId',
            'darkGroup', 'partnerDishId', 'originLabel', 'tastingNote', 'visualBrief', 'animationKey', 'designBasis', 'orderText', 'source', 'inspectText', 'featureLevelId']);
        for (const field of ['resolution', 'condition', 'handlerContract', 'precondition']) presentation.add(field);
        const rules = [...LEGACY_TABLES, 'Route', 'EventGoal', 'CookbookChallenge'] as const;
        this.version = legacyFixture ? 'V1.0-' + this.contentFingerprint : 'SESSION-1-' + fingerprint(
            JSON.stringify(rules.map(name => data[name]), (key, value) => presentation.has(key) ? undefined : value));
        this.global = index(data.GlobalSetting, 'key');
        this.items = index([...data.Ingredient, ...data.Dish], 'id');
        this.tags = index(data.Tag, 'tagId');
        this.states = index(data.State, 'stateId');
        this.recipes = index([...data.NormalRecipe, ...data.OddRecipe, ...data.DarkRecipe], 'recipeId');
        this.recipesByDish = index(Array.from(this.recipes.values()), 'outputDishId');
        this.slots = group(data.RecipeInput, 'recipeId');
        this.rules = index(data.ConflictRule, 'ruleId');
        this.effects = index(data.DishEffect, 'effectId');
        this.transitions = group(data.StateTransition, 'effectId');
        this.tools = index(data.Tool, 'toolId');
        this.mechanisms = index(data.LevelMechanism, 'mechanismId');
        this.gridUnitsPerTile = data.LevelMechanism.find(row => row.handlerKey === 'BLOCK_DAG')?.params.gridUnitsPerTile ?? 1;
        this.interactions = Array.from(index<Interaction>(data.IngredientInteraction, 'interactionId').values());
        this.levelIndex = index(data.Level, 'levelId');
        this.levels = Array.from(this.levelIndex.values())
            .filter(level => !['DISABLED', 'DRAFT', 'ARCHIVED'].includes(level.status))
            .sort((a, b) => a.sortIndex - b.sortIndex);
        this.objectives = group(data.LevelObjective, 'levelId');
        this.seeds = group(data.BoardInstance, 'levelId');
        this.arts = index(data.Art ?? [], 'artId');
        this.backdrops = index(data.Backdrop ?? [], 'id');
        this.cuisines = index(data.Cuisine ?? [], 'id');
        this.routes = index(data.Route ?? [], 'id');
        this.modes = index<Mode>(data.Mode ?? [], 'id') as Map<ModeId, Mode>;
        this.journals = index(data.Journal ?? [], 'id');
        this.journalsByDish = index(Array.from(this.journals.values()), 'dishId');
        this.journalsByLevel = index(Array.from(this.journals.values()), 'rewardLevelId');
        this.menu = index(data.MenuCard ?? [], 'dishId');
        this.menuByCuisine = group(Array.from(this.menu.values()), 'cuisineId');
        this.eventGoals = index(data.EventGoal ?? [], 'levelId');
        this.albumRules = index(data.AlbumRule ?? [], 'id');
        this.cookbookChallenges = index(data.CookbookChallenge ?? [], 'levelId');
        this.levelsByMode = group(this.levels.filter(level => level.mode), 'mode');
        this.levelsByRoute = group(this.levels.filter(level => level.routeId), 'routeId');
        for (const rows of Array.from(this.levelsByMode.values()).concat(Array.from(this.levelsByRoute.values())))
            rows.sort((a, b) => a.position - b.position || a.sortIndex - b.sortIndex);
        for (const mode of ['MAIN', 'LOCAL', 'DARK'] as const) {
            for (const level of this.levels.filter(row => row.mode === mode)) {
                for (const goal of this.objectives.get(level.levelId) ?? []) {
                    if ((goal.type === 'CRAFT_DISH' || goal.type === 'CRAFT_DARK_DISH') && !this.challengeByDish.has(goal.targetId))
                        this.challengeByDish.set(goal.targetId, level);
                }
            }
        }
        this.baseIngredients = Array.from(this.items.values()).filter(item => this.isBase(item.id));
        for (const link of data.IngredientTag) {
            requireConfig(this.items.has(link.ingredientId) && this.tags.has(link.tagId), '食材标签引用错误');
            const tags = this.itemTags.get(link.ingredientId) ?? new Set<string>();
            requireConfig(!tags.has(link.tagId), 'IngredientTag 重复引用 ' + link.ingredientId + '/' + link.tagId);
            tags.add(link.tagId);
            this.itemTags.set(link.ingredientId, tags);
        }
        this.validate();
        if (!legacyFixture) {
            this.validateCuisine();
            this.registerCookbookChallenges();
        }
    }

    private registerCookbookChallenges(): void {
        for (const { levelId, dishIds, ingredientIds } of this.cookbookChallenges.values()) {
            const level = this.levelIndex.get(levelId);
            requireConfig(level?.mode === 'MAIN' && this.levels.includes(level) && !level.requireBoardEmpty &&
                !level.moveLimit && !level.timeLimitSeconds &&
                level.mechanismIds.every(id => ['BLOCK_DAG', 'RECIPE_OFFER'].includes(this.mechanisms.get(id).handlerKey)) &&
                Array.isArray(dishIds) && dishIds.length > 0 && Array.isArray(ingredientIds) &&
                ingredientIds.length > 0 && ingredientIds.length <= level.trayCapacity &&
                ingredientIds.every(id => this.isBase(id)), 'CookbookChallenge 关卡或用料错误 ' + levelId);
            for (const id of dishIds) {
                requireConfig(this.recipesByDish.get(id)?.enabled && !this.challengeByDish.has(id),
                    'CookbookChallenge 配方缺失或关卡重复 ' + id);
                this.challengeByDish.set(id, level);
            }
        }
        requireConfig(Array.from(this.recipesByDish.values()).every(recipe =>
            !recipe.enabled || this.challengeByDish.has(recipe.outputDishId)), 'CookbookChallenge 缺少图鉴料理入口');
    }

    cookbookSeeds(levelId: string): ItemSeed[] {
        const challenge = this.cookbookChallenges.get(levelId);
        if (!challenge) return [];
        const base = this.seeds.get(levelId);
        const x = base.map(item => item.x), step = this.gridUnitsPerTile;
        const left = Math.round((Math.min(...x) + Math.max(...x) - (challenge.ingredientIds.length - 1) * step) / 2);
        const y = Math.min(...base.map(item => item.y)) - step;
        return challenge.ingredientIds.map((configId, i) => ({
            instanceId: levelId + '_COOKBOOK_' + (i + 1), configId, x: left + i * step, y, layer: 0,
            blockedBy: [], stateIds: this.item(configId).defaultStates, locked: false, protected: false,
        }));
    }

    isBase(id: string): boolean {
        const item = this.items.get(id);
        return item?.itemType === 'INGREDIENT' && item.enabled !== false &&
            (this.contentVersion === 'V1.0' || item.acquisition === 'BASE');
    }

    artKey(id: string, fallback = ''): string { return this.arts.get(id)?.liveKey || fallback; }
    itemArt(id: string): string { const item = this.item(id); return this.artKey(item.artId, item.iconKey); }
    get orderedCuisines(): Cuisine[] { return Array.from(this.cuisines.values()).sort((a, b) => a.sortIndex - b.sortIndex); }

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
        requireConfig(Array.isArray(ids), '状态必须为数组');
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
            requireConfig(Number.isInteger(item.x) && Number.isInteger(item.y) && Number.isInteger(item.layer) &&
                item.layer >= 0 && typeof item.locked === 'boolean' && Array.isArray(item.blockedBy) &&
                new Set(item.blockedBy).size === item.blockedBy.length,
                '无效棋盘坐标 ' + item.instanceId);
            for (const blocker of item.blockedBy) {
                const upper = byId.get(blocker);
                requireConfig(upper && upper.layer > item.layer, '无效遮挡关系 ' + item.instanceId + ' → ' + blocker);
            }
        }
    }

    private validateCuisine(): void {
        const present = (value: unknown) => typeof value === 'string' && value.trim().length > 0;
        const positive = (value: number) => Number.isSafeInteger(value) && value > 0;
        const natural = (value: number) => Number.isSafeInteger(value) && value >= 0;
        const unique = (values: unknown[]) => new Set(values).size === values.length;
        const visible = new Set(this.levels.map(level => level.levelId));
        requireConfig(this.modes.size === 3 && (['MAIN', 'LOCAL', 'DARK'] as const).every(id => {
            const mode = this.modes.get(id);
            return present(mode?.name) && present(mode?.entry);
        }), 'Mode 必须包含 MAIN / LOCAL / DARK');
        for (const field of ['plannedKey', 'liveKey'] as const)
            requireConfig(unique(Array.from(this.arts.values()).map(row => row[field]).filter(Boolean)), 'Art 重复 ' + field);
        for (const art of this.arts.values()) {
            const bundled = /^(food|dish)\/(art_[a-f0-9]+)$/.exec(art.plannedKey);
            const resource = /^(craft|backdrop|album)\/art_[a-f0-9]+$/.test(art.plannedKey);
            requireConfig(present(art.label) && (art.liveKey === null || art.liveKey === art.plannedKey) &&
                (bundled ? art.bundle === bundled[1] + '-art' && art.loadKey === bundled[2] + '/spriteFrame' :
                    resource && art.bundle === 'resources' && art.loadKey === 'art/' + art.plannedKey + '/spriteFrame'),
                'Art 分包或键错误 ' + art.artId);
        }
        for (const id of ['VIEW_56A1FF1DA3', 'VIEW_B886156587', 'VIEW_21BE5578E8', 'VIEW_0D24A0F235'])
            requireConfig(this.arts.has(this.backdrops.get(id)?.artId), 'Backdrop 缺少资源 ' + id);
        for (const row of this.backdrops.values())
            requireConfig(present(row.label) && this.arts.has(row.artId), 'Backdrop 引用错误 ' + row.id);
        for (const item of this.items.values()) {
            requireConfig(present(item.name) && present(item.iconKey) && this.arts.has(item.artId) &&
                typeof item.canTripleMatch === 'boolean' && typeof item.canBeRecipeInput === 'boolean' &&
                (item.itemType === 'INGREDIENT' ? item.acquisition === 'BASE' && item.collection === 'BASE' &&
                    typeof item.enabled === 'boolean' && present(item.inspectText) :
                    item.itemType === 'DISH' && item.acquisition === 'CONFIRM' && !item.canTripleMatch &&
                    natural(item.score) && ['FORMAL', 'PREP', 'ODD', 'DARK'].includes(item.collection)),
                'Ingredient/Dish 类型或美术引用错误 ' + item.id);
            if (item.collection === 'FORMAL') requireConfig(this.menu.has(item.id), 'MenuCard 缺少正菜 ' + item.id);
        }
        for (const recipe of this.recipes.values()) {
            const dish = this.items.get(recipe.outputDishId);
            if (recipe.category === 'DARK') requireConfig(darkGroups.includes(recipe.darkGroup) &&
                present(recipe.originLabel) && present(recipe.tastingNote), 'DarkRecipe 分类说明缺失 ' + recipe.recipeId);
            if (recipe.darkGroup === '南北差异') {
                const partner = this.recipesByDish.get(recipe.partnerDishId);
                requireConfig(partner?.darkGroup === '南北差异' && partner !== recipe &&
                    partner.partnerDishId === dish.id, '南北差异配方关联错误 ' + recipe.recipeId);
            } else requireConfig(!recipe.partnerDishId, '意外的南北差异关联 ' + recipe.recipeId);
            const expected = dish.collection === 'ODD' || dish.collection === 'DARK' ? dish.collection : 'NORMAL';
            requireConfig(recipe.category === expected && dish.category === expected && present(recipe.name) &&
                typeof recipe.enabled === 'boolean' && typeof recipe.isHidden === 'boolean' &&
                Number.isSafeInteger(recipe.priority), 'Recipe 类型错误 ' + recipe.recipeId);
        }
        const slotItems = (slot: Slot) => slot.selectorType === 'ID' ? [slot.selector, ...slot.alternativeIds] :
            [...this.baseIngredients.filter(item => this.itemTags.get(item.id)?.has(slot.selector)).map(item => item.id),
                ...slot.alternativeIds];
        const reachable = new Set(this.baseIngredients.map(item => item.id));
        const pending = Array.from(this.recipes.values()).filter(recipe => recipe.enabled);
        let previous = -1;
        while (reachable.size !== previous) {
            previous = reachable.size;
            for (const recipe of pending) {
                if (this.slots.get(recipe.recipeId).every(slot =>
                    slotItems(slot).some(id => reachable.has(id) && this.items.get(id)?.canBeRecipeInput &&
                        !Array.from(this.itemTags.get(id) ?? []).some(tag => recipe.forbiddenTags.includes(tag)))))
                    reachable.add(recipe.outputDishId);
            }
        }
        for (const recipe of pending) requireConfig(reachable.has(recipe.outputDishId), 'Recipe 备料不可达 ' + recipe.recipeId);
        for (const row of this.menu.values()) {
            const route = this.routes.get(row.routeId);
            requireConfig(this.items.get(row.dishId)?.collection === 'FORMAL' && reachable.has(row.dishId) &&
                this.cuisines.has(row.cuisineId) && ['日常家味', '地方招牌', '高端宴席'].includes(row.tier) &&
                ['明单', '寻艺'].includes(row.discovery) && this.arts.has(row.tierArtId) &&
                (row.discovery === '寻艺') === this.journalsByDish.has(row.dishId) &&
                (row.routeId === null || route?.cuisineId === row.cuisineId) &&
                (row.relatedDishId === null || (row.relatedDishId !== row.dishId && this.menu.has(row.relatedDishId))) &&
                Array.isArray(row.sourceIds) && row.sourceIds.every(id => /^SRC_\d+_\d+$/.test(id)) &&
                [row.setting, row.feature, row.request, row.caption, row.description, row.localVersion, row.tableScene,
                    row.comparison].every(present), 'MenuCard 记录错误 ' + row.dishId);
        }
        requireConfig(this.menu.size === 160 && this.journals.size === 24 && this.cuisines.size === 8,
            'MenuCard / Journal / Cuisine 数量错误');
        requireConfig(unique(this.orderedCuisines.map(row => row.sortIndex)), 'Cuisine 顺序重复');
        for (const row of this.cuisines.values()) {
            const cards = this.menuByCuisine.get(row.id) ?? [];
            requireConfig(present(row.name) && positive(row.sortIndex) && this.arts.has(row.sealArtId) &&
                positive(row.sealCount) && positive(row.folioCount) && cards.length === 20 &&
                cards.filter(card => card.discovery === '寻艺').length === 3 &&
                row.sealCount <= cards.length && row.folioCount <= 3, 'Cuisine 记录错误 ' + row.id);
        }
        for (const row of this.journals.values()) {
            const level = this.levelIndex.get(row.rewardLevelId);
            requireConfig(visible.has(row.rewardLevelId) && level?.rewardJournalId === row.id &&
                this.menu.get(row.dishId)?.discovery === '寻艺' &&
                this.recipesByDish.get(row.dishId)?.recipeId === row.recipeId && reachable.has(row.dishId) &&
                [row.unknownArtId, row.craftArtId, row.pageArtId, row.emblemArtId].every(id => this.arts.has(id)) &&
                [row.riddle, row.clue, row.reveal].every(present) && row.discoverEvent === 'CraftResolved' &&
                row.rewardEvent === 'FirstLevelWin', 'Journal 记录或奖励引用错误 ' + row.id);
        }
        const main = this.levelsByMode.get('MAIN') ?? [];
        const dark = this.levelsByMode.get('DARK') ?? [];
        requireConfig(main.length === 36 && dark.length === Array.from(this.recipes.values()).filter(row => row.category === 'DARK').length && this.routes.size === 16 &&
            this.levelsByMode.get('LOCAL')?.length === 64 && this.levels.length === 100 + dark.length &&
            unique(this.levels.map(level => level.sortIndex)), 'Level 模式数量或排序错误');
        for (const [i, level] of main.entries())
            requireConfig(level.position === i + 1 && level.openAfter === (main[i - 1]?.levelId ?? null) &&
                level.routeId === null && (i < 32 ? this.cuisines.has(level.cuisineId) : level.cuisineId === null),
                'Level 正篇顺序或前置错误 ' + level.levelId);
        for (const [i, level] of dark.entries())
            requireConfig(level.position === i + 1 && level.openAfter === null && level.routeId === null &&
                level.cuisineId === null, 'Level 挑战归属错误 ' + level.levelId);
        for (const row of this.routes.values()) {
            const feature = this.levelIndex.get(row.featureLevelId);
            const tables = this.levelsByRoute.get(row.id) ?? [];
            requireConfig(this.cuisines.has(row.cuisineId) && present(row.name) && positive(row.sortIndex) &&
                this.arts.has(row.coverArtId) && (row.featureLevelId === null ||
                    (feature?.mode === 'MAIN' && feature.cuisineId === row.cuisineId)) && tables.length === 4 &&
                tables.every((level, i) => level.mode === 'LOCAL' && level.cuisineId === row.cuisineId &&
                    level.position === i + 1 && level.openAfter === null),
                'Route 开放条件或桌次错误 ' + row.id);
        }
        for (const level of this.levels) {
            requireConfig(present(level.name) && present(level.orderText) && present(level.source) &&
                natural(level.moveLimit) && natural(level.timeLimitSeconds) && natural(level.seed) &&
                positive(level.trayCapacity) && typeof level.requireBoardEmpty === 'boolean' &&
                Array.isArray(level.ingredientPool) && level.ingredientPool.every(id => this.isBase(id)) &&
                (level.mode !== 'LOCAL' || this.routes.has(level.routeId)) &&
                (level.rewardJournalId === null || this.journalsByLevel.get(level.levelId)?.id === level.rewardJournalId),
                'Level 字段或奖励引用无效 ' + level.levelId);
        }
        for (const [id, rows] of this.seeds)
            requireConfig(this.levelIndex.has(id) && rows.every(row => this.isBase(row.configId) &&
                typeof row.protected === 'boolean'), 'BoardInstance 关卡或基础料引用错误 ' + id);
        for (const [id, rows] of this.objectives)
            requireConfig(this.levelIndex.has(id) && rows.every(row => row.countMode === 'CUMULATIVE' &&
                present(row.description) && positive(row.count) && typeof row.required === 'boolean' &&
                Array.isArray(row.eventTypes) && row.eventTypes.length > 0 &&
                row.eventTypes.every(event => ['CraftResolved', 'BoardCleared', 'MatchResolved', 'ItemCleared',
                    'ItemCollected', 'ChainEnded', 'StateChanged'].includes(event)) &&
                (row.type === 'CLEAR_BOARD' ? row.targetId === null :
                    row.type === 'CHAIN_CRAFT' || (row.type === 'STATE_GOAL' ? this.states.has(row.targetId) :
                        this.items.has(row.targetId)))), 'LevelObjective 字段错误 ' + id);
        for (const row of this.eventGoals.values())
            requireConfig(visible.has(row.levelId) && row.event === 'MatchResolved' && positive(row.groups) &&
                ['PENDING', 'ACTIVE'].includes(row.handler), 'EventGoal 记录错误 ' + row.levelId);
        const revisit = this.albumRules.get('REVISIT');
        requireConfig(this.albumRules.size === 1 && revisit?.collection === 'FORMAL_RARE' &&
            positive(revisit.requiredCount) && revisit.requiredCount <= this.journals.size && present(revisit.reward),
            'AlbumRule 回访门槛错误');
    }

    private validate(): void {
        for (const key of ['trayCapacity', 'maxTrayCapacity', 'tripleCount', 'minRecipeInputs',
            'maxRecipeInputs', 'maxChainDepth', 'maxEventsPerAction', 'moveCost', 'pairMaxPerInstance', 'prepSwipeMoveRefund']) {
            requireConfig(Number.isInteger(this.number(key)) && this.number(key) >= 0, '无效全局配置 ' + key);
        }
        for (const key of ['prepSwipeEnabled', 'dishOccupiesSlot', 'dishCanTriple']) this.enabled(key);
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
                (goal.type === 'CLEAR_BOARD' || goal.type === 'CHAIN_CRAFT' ||
                    (goal.type === 'STATE_GOAL' ? this.states.has(goal.targetId) : this.items.has(goal.targetId)))),
                '关卡目标无效 ' + level.levelId);
        }
    }
}


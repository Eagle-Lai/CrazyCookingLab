import { requireConfig } from './Validation';
import type { Config, Effect, ItemSeed, Level, Mechanism, Objective } from './Config';
import { executeEffect, targetEligible } from './Effects';
import type { Game } from './Game';
import type { Item } from './Recipes';

const passive = new Set([
    'OPEN_BOARD', 'BLOCK_DAG', 'RECIPE_OFFER', 'HIDDEN_HINT', 'EFFECT_QUEUE',
    'CHILL_PAIR', 'MUTATE_PAIR', 'BUBBLE_PAIR', 'SET_CAPACITY', 'MOVE_LIMIT',
    'TIME_LIMIT', 'MULTI_OBJECTIVE', 'CATEGORY_GOAL', 'COLLECT_GOAL', 'CHAIN_GOAL',
    'PROTECT_GOAL_ITEM', 'TOOL_RESTRICT',
]);
const stations = new Set(['HEAT_STATION', 'RESTORE_STATION', 'RESET_MUTATION', 'DELIVER_STATION']);
const targeted = new Set(['FROZEN_ITEM', 'REVEAL_BOX', 'SPOIL_TIMER', 'WARM_ZONE']);
const gates = new Set(['LOCKED_ITEM', 'MATCH_GROUP_LOCK', 'RECIPE_GATE']);
const extra = new Set(['CONVEYOR', 'WAVE_SPAWN', 'SECTION_GATE', 'ROTATE_BOARD', 'ALTERNATE_ZONE',
    'ORDERED_GOAL', 'INGREDIENT_QUOTA', 'CHAIN_BONUS', 'STATE_GOAL', 'PRELOAD_TRAY']);

export function validateMechanism(config: Config, level: Level, rows: ItemSeed[], mechanism: Mechanism): void {
    const { handlerKey: key, params: p } = mechanism;
    const fail = '关卡机制缺少必要配置 ' + level.levelId + ' / ' + mechanism.mechanismId;
    const ids = new Set(rows.map(item => item.instanceId));
    requireConfig(passive.has(key) || stations.has(key) || targeted.has(key) || gates.has(key) || extra.has(key), fail);
    if (p.effectId) requireConfig(config.effects.has(p.effectId), fail);
    if (targeted.has(key) || (gates.has(key) && p.targetInstanceIds !== undefined)) {
        requireConfig(Array.isArray(p.targetInstanceIds) && p.targetInstanceIds.length &&
            p.targetInstanceIds.every(id => ids.has(id)), fail);
    }
    if (gates.has(key) && !p.targetInstanceIds) requireConfig(rows.some(item => item.locked), fail);
    if (stations.has(key)) requireConfig(config.effects.has(p.effectId) && Number.isInteger(p.uses) && p.uses > 0, fail);
    if (key === 'BLOCK_DAG' && Number.isInteger(p.maxLayer)) requireConfig(rows.every(item => item.layer <= p.maxLayer), fail);
    if (key === 'SET_CAPACITY') requireConfig(p.capacity === level.trayCapacity, fail);
    if (key === 'RECIPE_OFFER') requireConfig(p.minInputs <= p.maxInputs &&
        p.minInputs >= config.number('minRecipeInputs') && p.maxInputs <= config.number('maxRecipeInputs'), fail);
    if (key === 'WAVE_SPAWN') {
        requireConfig(p.instanceWaves && Number.isInteger(p.waves) && p.waves > 1 && rows.every(item => {
            const wave = p.instanceWaves[item.instanceId];
            return Number.isInteger(wave) && wave >= 1 && wave <= p.waves &&
                item.blockedBy.every(id => p.instanceWaves[id] <= wave);
        }) && new Set(Object.values(p.instanceWaves)).size === p.waves, fail);
    }
    if (key === 'SECTION_GATE' || key === 'ALTERNATE_ZONE') {
        const count = p.sections ?? 2;
        requireConfig(Number.isInteger(count) && count > 1 &&
            (!p.instanceSections || rows.every(item => Number.isInteger(p.instanceSections[item.instanceId]) &&
                p.instanceSections[item.instanceId] >= 0 && p.instanceSections[item.instanceId] < count)), fail);
    }
    if (key === 'INGREDIENT_QUOTA') {
        const kinds = new Set(rows.filter(item => config.item(item.configId).category === p.category).map(item => item.configId));
        requireConfig(kinds.size <= p.maxKinds, fail);
    }
    if (key === 'STATE_GOAL') requireConfig(config.states.has(p.state) && Number.isInteger(p.count) && p.count > 0, fail);
    if (key === 'PRELOAD_TRAY') requireConfig(Array.isArray(p.initialIngredientIds) &&
        p.initialIngredientIds.length <= Math.min(p.maxItems, level.trayCapacity) &&
        p.initialIngredientIds.every(id => config.items.get(id)?.enabled !== false && config.items.has(id)), fail);
}

export class Mechanics {
    constructor(private readonly game: Game) {}

    get stationMechanisms(): Mechanism[] { return this.game.mechanisms.filter(r => stations.has(r.handlerKey)); }
    stationEffect(row: Mechanism): Effect { return row && this.game.config.effects.get(row.params.effectId); }
    stationTargets(row: Mechanism): Item[] {
        const effect = this.stationEffect(row);
        if (!effect || (this.game.data.mechanismUses[row.mechanismId] ?? 0) >= row.params.uses) return [];
        return this.game.activeItems.filter(item => targetEligible(this.game, effect, item));
    }
    stationUse(row: Mechanism, id: string): boolean {
        if (!this.stationTargets(row).some(item => item.instanceId === id)) return false;
        if (!executeEffect(this.game, this.stationEffect(row), 'ON_LEVEL_EVENT', id)) return false;
        const uses = this.game.data.mechanismUses;
        uses[row.mechanismId] = (uses[row.mechanismId] ?? 0) + 1;
        this.game.emit('EffectResolved', { message: row.name });
        return true;
    }

    prepare(): void {
        const { game } = this;
        for (const row of game.mechanisms) {
            if (row.handlerKey === 'FROZEN_ITEM') {
                for (const item of game.data.board.filter(item => this.targets(row, item)))
                    game.applyState(item, row.params.state);
            }
            if (gates.has(row.handlerKey) && row.params.targetInstanceIds)
                for (const item of game.data.board.filter(item => this.targets(row, item))) item.locked = true;
            if (row.handlerKey === 'PRELOAD_TRAY')
                for (const id of row.params.initialIngredientIds) game.data.tray.push(game.createItem(id));
        }
        game.data.peak = game.data.tray.length;
    }

    objectives(rows: Objective[]): Objective[] {
        const goal = this.game.mechanism('STATE_GOAL');
        if (!goal) return rows;
        return [...rows, { levelId: this.game.level.levelId, objectiveId: goal.mechanismId,
            type: 'STATE_GOAL', targetId: goal.params.state, count: goal.params.count, required: true,
            eventTypes: ['StateChanged'], description: goal.handlerContract }];
    }

    visible(item: Item): boolean {
        const wave = this.game.mechanism('WAVE_SPAWN');
        return !wave || wave.params.instanceWaves[item.instanceId] === this.game.data.wave;
    }

    readyForResult(): void {
        const { game } = this;
        if (!game.remainingBoard.length && game.data.wave < (game.mechanism('WAVE_SPAWN')?.params.waves ?? 1)) {
            game.data.wave++;
            game.touch();
            game.emit('EffectResolved', { message: '新一批食材已上桌' });
        }
        const gate = game.mechanism('ALTERNATE_ZONE');
        if (gate && !game.selectable.length && game.remainingBoard.some(item => game.available(item, true)))
            this.advanceZone(gate, true);
    }

    private section(row: Mechanism, item: Item): number {
        return row.params.instanceSections?.[item.instanceId] ?? Math.abs(item.x) % (row.params.sections ?? 2);
    }
    allowed(item: Item): boolean {
        const rules = this.game.mechanisms.filter(row => ['SECTION_GATE', 'ALTERNATE_ZONE'].includes(row.handlerKey));
        return rules.every(row => this.section(row, item) === this.game.data.section);
    }
    selectSection(index: number): boolean {
        const { game } = this;
        const row = game.mechanism('SECTION_GATE');
        if (!row || !Number.isInteger(index) || index < 0 || index >= row.params.sections || index === game.data.section)
            return false;
        game.data.section = index;
        game.touch();
        return true;
    }
    canSwitchSection(): boolean {
        const row = this.game.mechanism('SECTION_GATE');
        return !!row && this.game.remainingBoard.some(item => this.game.available(item, true) &&
            this.section(row, item) !== this.game.data.section);
    }

    private advanceZone(row: Mechanism, requireItem: boolean): void {
        const { game } = this;
        const count = row.params.sections ?? 2;
        for (let i = 1; i < count; i++) {
            const next = (game.data.section + i) % count;
            if (!requireItem || game.remainingBoard.some(item => game.available(item, true) && this.section(row, item) === next)) {
                game.data.section = next;
                return;
            }
        }
    }

    clickBox(item: Item): boolean {
        const row = this.game.mechanism('REVEAL_BOX');
        return !!row && this.targets(row, item);
    }
    reveal(item: Item): boolean {
        const row = this.game.mechanism('REVEAL_BOX');
        return executeEffect(this.game, this.game.config.effects.get(row.params.effectId), 'ON_LEVEL_EVENT', item.instanceId);
    }

    onClick(): void {
        const { game } = this;
        for (const row of game.mechanisms) {
            const p = row.params;
            const turn = game.data.turns;
            switch (row.handlerKey) {
            case 'SPOIL_TIMER':
            case 'WARM_ZONE':
                if (turn === p.turns) for (const item of game.activeItems.filter(item => this.targets(row, item)))
                    game.enqueueEffect(p.effectId, item.instanceId);
                break;
            case 'CONVEYOR':
            case 'ROTATE_BOARD':
                if (turn % (p.period ?? 1) === 0) this.rotate(row);
                break;
            case 'ALTERNATE_ZONE':
                if (turn % p.period === 0) this.advanceZone(row, false);
                break;
            }
        }
    }

    private rotate(row: Mechanism): void {
        const { game } = this;
        const cells = game.selectable.filter(item => !row.params.targetInstanceIds || this.targets(row, item));
        const groups = row.handlerKey === 'ROTATE_BOARD' ? [cells] : Array.from(new Set(cells.map(item => item.y)))
            .map(y => cells.filter(item => item.y === y).sort((a, b) => a.x - b.x));
        const step = row.params.steps ?? row.params.shiftCells;
        for (const items of groups.filter(items => items.length > 1)) {
            const points = items.map(item => [item.x, item.y]);
            items.forEach((item, i) => {
                const next = ((i + step) % items.length + items.length) % items.length;
                [item.x, item.y] = points[next];
            });
            game.emit('EffectResolved', { message: row.name });
        }
    }

    match(configId: string): void {
        const count = this.game.data.matchCount;
        const lock = this.game.mechanism('LOCKED_ITEM');
        if (lock && count >= lock.params.count) this.unlock(lock);
        const group = this.game.mechanism('MATCH_GROUP_LOCK');
        if (group && group.params.ingredientId === configId) {
            const data = this.game.data.mechanismUses;
            const num = data[group.mechanismId] = (data[group.mechanismId] ?? 0) + 1;
            if (num >= group.params.count) this.unlock(group);
        }
    }

    craft(id: string): void {
        const gate = this.game.mechanism('RECIPE_GATE');
        if (gate?.params.recipeId === id) this.unlock(gate);
    }

    private unlock(row: Mechanism): void {
        const { game } = this;
        const items = game.remainingBoard.filter(item => item.locked &&
            (!row.params.targetInstanceIds || this.targets(row, item)));
        for (const item of items) item.locked = false;
        if (items.length) { game.touch(); game.emit('EffectResolved', { message: '已解锁 ' + items.length + ' 件食材' }); }
    }

    rewardDepth(depth: number): void {
        const { game } = this;
        const row = game.mechanism('CHAIN_BONUS');
        if (!row || row.params.minDepth > depth || game.data.mechanismUses[row.mechanismId] === game.data.chainId) return;
        game.data.mechanismUses[row.mechanismId] = game.data.chainId;
        game.data.score += row.params.bonus;
        game.emit('EffectResolved', { message: row.name, amount: row.params.bonus });
    }

    private targets(row: Mechanism, item: Item): boolean {
        return row.params.targetInstanceIds?.includes(item.instanceId) ?? false;
    }
}


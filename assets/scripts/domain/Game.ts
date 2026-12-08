import { Config, EventGoal, Interaction, Level, Mechanism, ModeId, Objective, requireConfig } from './Config';
import { Candidate, Item, Recipes } from './Recipes';
import { EffectQueue, executeEffect, targetEligible } from './Effects';
import { Mechanics } from './Mechanics';

export type State = 'PREPARING' | 'PLAYER_INPUT' | 'ITEM_MOVING' | 'RESOLVING_MATCH' |
    'RECIPE_OFFER' | 'CRAFTING' | 'EFFECT_RESOLVING' | 'CHECK_RESULT' | 'WIN' | 'FAIL';
export interface GameEvent {
    type: string; id: string; chainId: number; items?: Item[]; recipeId?: string;
    dishId?: string; amount?: number; effectId?: string; message?: string; released?: number;
}
export interface Pair {
    id: string; sourceId: string; targetId: string; config: Interaction; revision: number;
}
interface Undo { instanceId: string; anchor: Item | null; }
export type LevelMode = 'campaign' | 'dark';
export interface Snapshot {
    configVersion: string; sessionId: string; levelId: string | null;
    mode?: ModeId; routeId?: string | null; levelMode?: LevelMode;
    cookbookDeal?: true; cookbookDishId?: string;
    board: Item[]; tray: Item[]; capacity: number; revision: number; sequence: number;
    moves: number; extraMoves: number; elapsed: number; peak: number; score: number; chainId: number;
    chainRecipes: string[]; chainClosed: boolean; effectUses: Record<string, number>;
    effectKeys: string[]; pairUses: Record<string, number>; toolStocks: Record<string, number>;
    toolUses: Record<string, number>; progress: Record<string, number>; counted: Record<string, string[]>;
    sessionEpoch?: number;
    newDishIds?: string[];
    discoveries: string[]; eventNumber: number; anchor: Item | null; undo: Undo | null;
    turns: number; matchCount: number; wave: number; section: number; mechanismUses: Record<string, number>;
    state: State; failReason: string;
}

export function copy<T>(value: T): T { return JSON.parse(JSON.stringify(value)) as T; }

export class Game {
    data: Snapshot;
    readonly recipes: Recipes;
    readonly level: Level | null;
    readonly objectives: Objective[];
    readonly eventGoal: EventGoal | undefined;
    readonly mechanisms: Mechanism[];
    readonly rules: Mechanics;
    readonly cookbookIngredientIds: ReadonlySet<string>;
    readonly events: GameEvent[] = [];
    private readonly queue: EffectQueue;
    private candidatesAt = -1;
    private cachedCandidates: Candidate[] = [];

    constructor(readonly config: Config, levelId: string | null, sessionId: string, snapshot?: Snapshot,
        private readonly wasDiscovered: (dishId: string) => boolean = () => false, cookbookDishId?: string) {
        const level = config.levelIndex.get(levelId);
        this.level = level && config.levels.includes(level) ? level : null;
        requireConfig(!levelId || this.level, '关卡不可用 ' + levelId);
        this.eventGoal = config.eventGoals.get(levelId);
        this.mechanisms = (this.level?.mechanismIds ?? []).map(id => config.mechanisms.get(id));
        this.rules = new Mechanics(this);
        this.objectives = this.rules.objectives(config.objectives.get(levelId) ?? []);
        this.recipes = new Recipes(config);
        this.queue = new EffectQueue(this);
        const extra = (!snapshot || snapshot.cookbookDeal === true) ? config.cookbookSeeds(levelId) : [];
        this.cookbookIngredientIds = new Set(extra.map(seed => seed.instanceId));
        const selectedDish = snapshot ? snapshot.cookbookDishId : cookbookDishId;
        requireConfig(selectedDish === undefined || (extra.length > 0 &&
            config.cookbookChallenges.get(levelId).dishIds.includes(selectedDish)), '图鉴挑战料理与关卡不符');
        this.data = {
            configVersion: config.version, sessionId, levelId,
            mode: this.level?.mode, routeId: this.level?.routeId ?? null,
            ...(extra.length ? { cookbookDeal: true, cookbookDishId: selectedDish } as const : {}),
            board: [...(config.seeds.get(levelId) ?? []), ...extra].map(item => ({ ...copy(item), removed: false, sequence: 0 })),
            tray: [], capacity: this.level?.trayCapacity ?? config.number('trayCapacity'), revision: 0, sequence: 0,
            moves: 0, extraMoves: 0, elapsed: 0, peak: 0, score: 0, chainId: 0, chainRecipes: [], chainClosed: false,
            effectUses: {}, effectKeys: [], pairUses: {}, toolStocks: {}, toolUses: {}, progress: {}, counted: {},
            discoveries: [], eventNumber: 0, anchor: null, undo: null, state: 'PREPARING', failReason: '',
            turns: 0, matchCount: 0, wave: 1, section: 0, mechanismUses: {},
        };
        for (const tool of config.tools.values()) this.data.toolStocks[tool.toolId] =
            this.level ? (this.level.toolStocks[tool.toolId] ?? tool.initialStock) : 0;
        for (const goal of this.objectives) this.data.progress[goal.objectiveId] = 0;
        if (snapshot) {
            const migrated = config.contentVersion === 'V1.0' ?
                { turns: snapshot.moves, matchCount: 0, wave: 1, section: 0, mechanismUses: {}, ...snapshot } : snapshot;
            // These releases share identical board and simulation rules. Only mode entry changed.
            const compatible = config.version === 'SESSION-1-ef463eb2' && migrated.configVersion === 'SESSION-1-ce1e81fd'
                ? { ...migrated, configVersion: config.version } : migrated;
            const menuVersions = ['SESSION-1-d7d5f264', 'SESSION-1-4acee75b', 'SESSION-1-d0b037b3', 'SESSION-1-1ae8086e'];
            const menuVersion = menuVersions.indexOf(config.version);
            const expandedOrders = menuVersion > 0;
            const tunedDeal = expandedOrders || config.version === 'SESSION-1-d7d5f264';
            const offsetDeal = config.version === 'SESSION-1-22589ccc' || tunedDeal;
            const restored = offsetDeal && compatible.configVersion === 'SESSION-1-1a9c1991'
                ? this.restoreOffsetDeal(compatible)
                : offsetDeal && compatible.configVersion === 'SESSION-1-bf0df54d'
                    ? { ...compatible, configVersion: 'SESSION-1-22589ccc' } : compatible;
            if (tunedDeal && restored.configVersion === 'SESSION-1-22589ccc') this.keepPreviousDeal(restored);
            // Existing boards retain their geometry and ingredients in the expanded menu.
            const olderMenu = menuVersions.slice(0, menuVersion).includes(restored.configVersion);
            const current = expandedOrders && olderMenu
                ? { ...restored, configVersion: config.version } : restored;
            this.validateSnapshot(current);
            this.data = copy(current);
        } else {
            this.rules.prepare();
            this.settle();
        }
    }

    snapshot(): Snapshot { return copy(this.data); }

    private keepPreviousDeal(saved: Snapshot): void {
        // The retune permutes occupants across the same physical slots. Validate an
        // ongoing round against that geometry and keep its version on subsequent saves.
        const board = this.data.board;
        requireConfig(Array.isArray(saved.board) && saved.board.length === board.length, '存档棋盘数量错误');
        const position = (item: Item) => [item.layer, item.x, item.y].join(',');
        const savedById = new Map(saved.board.map(item => [item.instanceId, item]));
        const occupants = new Map(saved.board.map(item => [position(item), item.instanceId]));
        const slots = new Map(board.map(item => [position(item), item]));
        const occupantByNewId = new Map(board.map(slot => [slot.instanceId, occupants.get(position(slot))]));
        requireConfig(savedById.size === board.length && occupants.size === board.length &&
            board.every(item => savedById.has(item.instanceId) && occupants.has(position(item))), '存档棋盘位置错误');
        this.data.board = board.map(seed => {
            const slot = slots.get(position(savedById.get(seed.instanceId)));
            return { ...seed, x: slot.x, y: slot.y, layer: slot.layer,
                blockedBy: slot.blockedBy.map(id => occupantByNewId.get(id)) };
        });
        this.data.configVersion = saved.configVersion;
    }

    private restoreOffsetDeal(snapshot: Snapshot): Snapshot {
        const saved = copy(snapshot);
        const seeds = new Map(this.data.board.map(item => [item.instanceId, item]));
        // The deal changed coordinates and covers. Collected ingredients, timers,
        // tray order and already resolved recipe events still belong to this run.
        for (const item of [...saved.board, ...saved.tray, saved.anchor, saved.undo?.anchor]) {
            const seed = item && seeds.get(item.instanceId);
            if (seed) Object.assign(item, { x: seed.x, y: seed.y, layer: seed.layer });
        }
        for (const item of saved.board) {
            const seed = seeds.get(item.instanceId);
            if (seed) item.blockedBy = seed.blockedBy.slice();
        }
        saved.configVersion = this.config.version;
        return saved;
    }

    private validateSnapshot(s: Snapshot): void {
        requireConfig(s.configVersion === this.data.configVersion && s.levelId === this.data.levelId &&
            s.sessionId === this.data.sessionId && typeof s.sessionId === 'string' && s.sessionId &&
            s.cookbookDeal === this.data.cookbookDeal &&
            ['PLAYER_INPUT', 'RECIPE_OFFER', 'WIN', 'FAIL'].includes(s.state) &&
            (this.config.contentVersion === 'V1.0' || (s.mode === this.data.mode && s.routeId === this.data.routeId)) &&
            Array.isArray(s.tray) && Array.isArray(s.board) &&
            Number.isInteger(s.capacity) && s.capacity >= this.data.capacity &&
            s.capacity <= this.config.number('maxTrayCapacity') && s.tray.length <= s.capacity, '存档版本或槽位错误');
        const dict = (v: unknown) => !!v && typeof v === 'object' && !Array.isArray(v);
        const strings = (v: unknown) => Array.isArray(v) && v.every(id => typeof id === 'string');
        const counts = [s.effectUses, s.pairUses, s.toolStocks, s.toolUses, s.progress, s.mechanismUses];
        requireConfig(counts.every(v => dict(v) && Object.values(v).every(n => Number.isSafeInteger(n) && n >= 0)) &&
            dict(s.counted) && Object.values(s.counted).every(strings) && strings(s.effectKeys) &&
            typeof s.chainClosed === 'boolean' && typeof s.failReason === 'string', '存档效果或进度记录错误');
        requireConfig(s.newDishIds === undefined || (strings(s.newDishIds) && s.newDishIds.every(id =>
            this.config.items.get(id)?.itemType === 'DISH')), '存档新菜记录错误');
        requireConfig(s.sessionEpoch === undefined || Number.isSafeInteger(s.sessionEpoch) && s.sessionEpoch > 0,
            '存档会话序号错误');
        const validAnchor = (v: Item | null) => v === null || (dict(v) && s.board.some(item =>
            item.instanceId === v.instanceId && item.configId === v.configId && item.x === v.x && item.y === v.y));
        requireConfig(validAnchor(s.anchor) && (s.undo === null || (dict(s.undo) &&
            s.tray.some(item => item.instanceId === s.undo.instanceId) && validAnchor(s.undo.anchor))), '存档撤回位置错误');
        const seeds = new Map(this.data.board.map(item => [item.instanceId, item]));
        requireConfig(s.board.length === seeds.size, '存档棋盘数量错误');
        this.config.validateBoard(s.board);
        const seen = new Set<string>();
        const validTimer = (item: Item) => {
            const max = Math.max(0, ...Array.from(this.config.effects.values())
                .filter(effect => effect.effectType === 'FREEZE').map(effect => effect.params.durationTurns ?? 0));
            const turns = item.freeze ?? 0;
            return Number.isSafeInteger(turns) && turns >= 0 && turns <= max &&
                (!turns || item.stateIds.includes('FROZEN')) &&
                Number.isSafeInteger(item.guard ?? 0) && (item.guard ?? 0) >= 0;
        };
        requireConfig(new Set(s.board.map(item => item.ingredientFrom ?? item.instanceId)).size === seeds.size,
            '存档洗牌实例重复');
        for (const item of s.board) {
            const seed = seeds.get(item.instanceId);
            requireConfig(seed && seeds.get(item.ingredientFrom ?? item.instanceId)?.configId === item.configId &&
                (!item.ingredientFrom || (s.toolUses.TOOL_SHUFFLE > 0 && !this.cookbookIngredientIds.has(item.instanceId))) && seed.layer === item.layer &&
                JSON.stringify(seed.blockedBy) === JSON.stringify(item.blockedBy) &&
                typeof item.removed === 'boolean' && validTimer(item) &&
                (this.config.contentVersion === 'V1.0' || (seed.x === item.x && seed.y === item.y &&
                    seed.protected === item.protected)), '存档棋盘实例错误 ' + item.instanceId);
        }
        for (const item of s.tray) {
            const existing = s.board.find(board => board.instanceId === item.instanceId);
            this.config.item(item.configId);
            this.config.validateStates(item.stateIds);
            requireConfig(!seen.has(item.instanceId) && !item.removed && (!existing ||
                (existing.removed && existing.configId === item.configId)) && item.sequence > 0 &&
                item.sequence <= s.sequence && validTimer(item), '存档槽位实例错误 ' + item.instanceId);
            seen.add(item.instanceId);
        }
        for (const value of [s.revision, s.sequence, s.moves, s.extraMoves, s.peak, s.score, s.chainId, s.eventNumber])
            requireConfig(Number.isSafeInteger(value) && value >= 0, '存档计数错误');
        requireConfig([s.turns, s.matchCount, s.wave, s.section].every(value => Number.isSafeInteger(value) && value >= 0) &&
            s.wave >= 1 && s.wave <= (this.mechanism('WAVE_SPAWN')?.params.waves ?? 1) && !!s.mechanismUses,
            '存档机制进度错误');
        requireConfig(Number.isFinite(s.elapsed) && s.elapsed >= 0 && s.peak <= s.capacity && s.matchCount <= s.eventNumber &&
            (this.config.contentVersion === 'V1.0' || s.peak >= s.tray.length) &&
            (this.config.contentVersion === 'V1.0' || !this.level?.moveLimit ||
                s.moves <= this.level.moveLimit + s.extraMoves) &&
            Array.isArray(s.chainRecipes) && Array.isArray(s.discoveries) &&
            new Set(s.discoveries).size === s.discoveries.length &&
            s.chainRecipes.every(id => this.config.recipes.has(id)) &&
            s.discoveries.every(id => this.config.recipes.has(id)), '存档链或计时错误');
        for (const goal of this.objectives) requireConfig(Number.isInteger(s.progress[goal.objectiveId]) &&
            s.progress[goal.objectiveId] >= 0, '存档订单错误');
        for (const tool of this.config.tools.values()) {
            const uses = s.toolUses[tool.toolId] ?? 0;
            const initial = this.data.toolStocks[tool.toolId];
            requireConfig(Number.isInteger(s.toolStocks[tool.toolId]) && s.toolStocks[tool.toolId] >= 0 &&
                Number.isInteger(uses) && uses >= 0 && uses <= tool.maxUsePerLevel &&
                (this.config.contentVersion === 'V1.0' || s.toolStocks[tool.toolId] <= initial), '存档道具错误 ' + tool.toolId);
        }
    }

    get open(): boolean { return this.data.state === 'PLAYER_INPUT' || this.data.state === 'RECIPE_OFFER'; }
    get remainingBoard(): Item[] { return this.data.board.filter(item => !item.removed && this.rules.visible(item)); }
    get movesLeft(): number {
        return this.level?.moveLimit ? this.level.moveLimit + this.data.extraMoves - this.data.moves : Infinity;
    }
    get moveCost(): number { return this.mechanism('MOVE_LIMIT')?.params.cost ?? this.config.number('moveCost'); }
    get secondsLeft(): number {
        const limit = this.level?.timeLimitSeconds || this.mechanism('TIME_LIMIT')?.params.seconds;
        return limit ? Math.max(0, limit - this.data.elapsed) : Infinity;
    }
    mechanism(handler: string): Mechanism | undefined { return this.mechanisms.find(row => row.handlerKey === handler); }
    blocked(item: Item): boolean {
        return item.blockedBy.some(id => !this.data.board.find(board => board.instanceId === id)?.removed);
    }
    available(item: Item, ignoreSection = false): boolean {
        return !item.removed && this.rules.visible(item) && !item.locked && !this.blocked(item) &&
            (ignoreSection || this.rules.allowed(item)) &&
            item.stateIds.every(id => this.config.states.get(id)?.allowBoardClick);
    }
    get selectable(): Item[] { return this.remainingBoard.filter(item => this.available(item)); }
    get activeItems(): Item[] { return [...this.remainingBoard, ...this.data.tray]; }

    candidates(): Candidate[] {
        if (this.candidatesAt !== this.data.revision) {
            const band = this.mechanism('RECIPE_OFFER')?.params;
            this.cachedCandidates = !this.level || band ? this.recipes.scan(this.data.tray, this.data.revision) : [];
            if (band) this.cachedCandidates = this.cachedCandidates.filter(candidate =>
                candidate.instanceIds.length >= band.minInputs && candidate.instanceIds.length <= band.maxInputs);
            this.candidatesAt = this.data.revision;
        }
        return this.cachedCandidates;
    }

    touch(): void { this.data.revision++; }
    private startChain(): void {
        this.endChain();
        this.data.chainId++;
        this.data.chainRecipes = [];
        this.data.effectKeys = [];
        this.data.chainClosed = false;
    }
    private endChain(): void {
        if (this.data.chainId && !this.data.chainClosed) {
            this.data.chainClosed = true;
            this.emit('ChainEnded', { amount: this.data.chainRecipes.length });
        }
    }
    private ensureChain(): void {
        if (!this.data.chainId || this.data.chainClosed) this.startChain();
    }

    emit(type: string, values: Partial<GameEvent> = {}): void {
        const event = { ...values, type, id: this.data.sessionId + ':' + (++this.data.eventNumber),
            chainId: this.data.chainId };
        this.events.push(copy(event));
        for (const goal of this.objectives) {
            if (!goal.eventTypes.includes(type)) continue;
            const id = goal.objectiveId;
            if (this.mechanism('ORDERED_GOAL')?.params.strict && this.objectives.slice(0, this.objectives.indexOf(goal))
                .some(previous => previous.required && this.data.progress[previous.objectiveId] < previous.count)) continue;
            switch (goal.type) {
            case 'CHAIN_CRAFT':
                this.data.progress[id] = Math.max(this.data.progress[id], event.amount ?? 0);
                break;
            case 'CLEAR_BOARD':
                this.data.progress[id] = goal.count;
                break;
            case 'CRAFT_DISH':
            case 'CRAFT_DARK_DISH':
                if (event.items?.[0]?.configId === goal.targetId) this.data.progress[id]++;
                break;
            default: {
                const ids = this.data.counted[id] ?? (this.data.counted[id] = []);
                for (const item of event.items ?? []) {
                    const qualifies = goal.type === 'STATE_GOAL' ? item.stateIds.includes(goal.targetId) :
                        item.configId === goal.targetId;
                    if (!qualifies || ids.includes(item.instanceId)) continue;
                    ids.push(item.instanceId);
                    this.data.progress[id]++;
                }
            }
            }
        }
    }

    collectStroke(ids: readonly string[], revision: number): boolean {
        if (!this.level || !this.open || revision !== this.data.revision || !this.config.enabled('prepSwipeEnabled') ||
            ids.length < 2 || ids.length > this.config.number('maxRecipeInputs') || new Set(ids).size !== ids.length) return false;
        const surface = ids.map(id => this.data.board.find(item => item.instanceId === id));
        if (!surface.every(item => item && this.available(item) && !this.rules.clickBox(item))) return false;
        for (let i = 1; i < surface.length; i++) {
            const dx = Math.abs(surface[i].x - surface[i - 1].x), dy = Math.abs(surface[i].y - surface[i - 1].y);
            const unit = this.config.gridUnitsPerTile;
            if (Math.max(dx, dy) !== unit || Math.min(dx, dy) > unit / 2) return false;
        }
        // Resolve against a copy so a blocked slot, a state change, or an invalid combination never takes half a gesture.
        const trial = new Game(this.config, this.level.levelId, this.data.sessionId, this.data, this.wasDiscovered);
        const refund = this.level.moveLimit ? this.config.number('prepSwipeMoveRefund') : 0;
        trial.data.extraMoves += refund;
        const events: GameEvent[] = [];
        for (const id of ids) {
            if (!trial.click(id)) return false;
            events.push(...trial.events);
        }
        const matched = events.some(event => event.type === 'MatchResolved' &&
            ids.every(id => event.items.some(item => item.instanceId === id)));
        const offer = trial.candidates().some(row => ids.every(id => row.instanceIds.includes(id)));
        if ((!matched && !offer) || trial.data.state === 'FAIL') return false;
        this.data = trial.data;
        this.data.undo = null;
        this.candidatesAt = -1;
        this.events.length = 0;
        this.events.push(...events);
        this.emit('PrepStroke', { message: (matched ? '连划三同' : '连划配菜') + (refund ? ' · 节省 ' + refund + ' 步' : '') });
        return true;
    }

    click(instanceId: string): boolean {
        const item = this.data.board.find(row => row.instanceId === instanceId);
        if (!this.open || !item || !this.available(item) || this.secondsLeft <= 0) return false;
        if (this.rules.clickBox(item)) {
            this.begin('EFFECT_RESOLVING');
            this.ensureChain();
            const revealed = this.rules.reveal(item);
            this.settle();
            return revealed;
        }
        if (this.movesLeft < this.moveCost ||
            this.data.tray.length >= this.data.capacity) return false;
        const oldAnchor = this.data.anchor;
        this.begin('ITEM_MOVING');
        this.startChain();
        item.removed = true;
        this.data.anchor = copy(item);
        const collected = { ...copy(item), removed: false, blockedBy: [], sequence: ++this.data.sequence };
        this.data.tray.push(collected);
        this.data.moves += this.moveCost;
        this.data.turns++;
        this.data.peak = Math.max(this.data.peak, this.data.tray.length);
        this.emit('ItemCollected', { items: [collected] });
        this.touch();
        const before = this.events.length;
        const hadTimers = this.activeItems.some(row => row.freeze > 0 || row.guard > 0);
        this.advanceTurn();
        this.resolveTriples();
        const priorWave = this.data.wave;
        if (!hadTimers && !this.events.slice(before).some(event =>
            ['MatchResolved', 'StateChanged', 'EffectResolved'].includes(event.type)))
            this.data.undo = { instanceId, anchor: oldAnchor };
        this.settle();
        if (priorWave !== this.data.wave ||
            this.mechanisms.some(row => ['SPOIL_TIMER', 'WARM_ZONE', 'ALTERNATE_ZONE'].includes(row.handlerKey)))
            this.data.undo = null;
        return true;
    }

    addIngredient(id: string): boolean {
        if (this.level || !this.open || this.data.tray.length >= this.data.capacity ||
            !this.config.isBase(id)) return false;
        this.begin('ITEM_MOVING');
        this.startChain();
        this.data.tray.push(this.createItem(id));
        this.touch();
        this.settle();
        return true;
    }

    clearLab(): void {
        if (this.level || !this.open) return;
        this.begin('RESOLVING_MATCH');
        this.endChain();
        this.data.tray = [];
        this.touch();
        this.settle();
    }

    cancelOffer(): void {
        if (this.data.state !== 'RECIPE_OFFER') return;
        this.events.length = 0;
        this.endChain();
        this.data.state = 'PLAYER_INPUT';
    }

    releasedSlots(candidate: Candidate): number {
        const dish = this.config.item(this.config.recipes.get(candidate.recipeId).outputDishId);
        const serve = this.data.cookbookDeal && !dish.canBeRecipeInput &&
            this.config.cookbookChallenges.get(this.data.levelId).dishIds.includes(dish.id);
        return candidate.instanceIds.length - Number(this.config.enabled('dishOccupiesSlot') && !serve);
    }

    craft(candidate: Candidate): boolean {
        if (!this.open || candidate.revision !== this.data.revision) return false;
        const actual = this.candidates().find(row => row.id === candidate.id && row.recipeId === candidate.recipeId &&
            JSON.stringify(row.instanceIds) === JSON.stringify(candidate.instanceIds));
        if (!actual) return false;
        const recipe = this.config.recipes.get(actual.recipeId);
        const selected = this.data.tray.filter(item => actual.instanceIds.includes(item.instanceId));
        if (!this.recipes.allocate(recipe, selected)) return false;
        const inTray = this.releasedSlots(actual) < actual.instanceIds.length;
        this.begin('CRAFTING');
        this.ensureChain();
        this.removeTray(actual.instanceIds);
        const dish = this.createItem(recipe.outputDishId);
        const definition = this.config.item(dish.configId);
        const first = !this.data.discoveries.includes(recipe.recipeId) && !this.wasDiscovered(dish.configId);
        if (first) (this.data.newDishIds ??= []).push(dish.configId);
        if (inTray) this.data.tray.push(dish);
        this.data.score += definition.score ?? 0;
        if (!this.data.discoveries.includes(recipe.recipeId)) this.data.discoveries.push(recipe.recipeId);
        if (!this.data.chainRecipes.includes(recipe.recipeId)) this.data.chainRecipes.push(recipe.recipeId);
        this.emit('CraftResolved', { recipeId: recipe.recipeId, dishId: dish.configId, items: [dish], amount: definition.score,
            released: actual.instanceIds.length - (inTray ? 1 : 0) });
        this.rules.craft(recipe.recipeId);
        for (const id of new Set([...(definition.effectIds ?? []), ...recipe.effectIds])) {
            if (id !== 'FX_TEA_FIRST' || first) this.queue.enqueue(id, 'ON_CRAFT', dish.instanceId);
        }
        this.resolveQueue();
        this.settle();
        return true;
    }

    pairs(): Pair[] {
        const result: Pair[] = [];
        for (const cfg of this.config.interactions) {
            for (const source of this.data.tray.filter(item => item.configId === cfg.sourceId)) {
                for (const target of this.data.tray.filter(item => item.configId === cfg.targetId)) {
                    if (source === target || [source, target].some(item => item.locked ||
                        item.stateIds.some(id => cfg.blockedStates.includes(id)))) continue;
                    const id = JSON.stringify([cfg.interactionId, [source.instanceId, target.instanceId].sort()]);
                    if (result.some(pair => pair.id === id) || (this.data.pairUses[id] ?? 0) >=
                        Math.min(cfg.maxUsePerPair, this.config.number('pairMaxPerInstance'))) continue;
                    result.push({ id, sourceId: source.instanceId, targetId: target.instanceId,
                        config: cfg, revision: this.data.revision });
                }
            }
        }
        return result;
    }

    confirmPair(pair: Pair): boolean {
        if (!this.open || pair.revision !== this.data.revision) return false;
        const actual = this.pairs().find(row => row.id === pair.id && row.sourceId === pair.sourceId &&
            row.targetId === pair.targetId && row.config.actionType !== 'HINT' && row.config.effectId);
        if (!actual) return false;
        this.begin('EFFECT_RESOLVING');
        this.ensureChain();
        this.queue.enqueue(actual.config.effectId, 'ON_PAIR_CONFIRM', actual.sourceId, actual.targetId);
        const applied = this.resolveQueue();
        if (applied) {
            this.data.pairUses[actual.id] = (this.data.pairUses[actual.id] ?? 0) + 1;
            if (actual.config.consumesInput) this.removeTray([actual.sourceId, actual.targetId]);
            this.emit('PairConfirmed', { message: actual.config.feedback });
        }
        this.settle();
        return applied;
    }

    toolTargets(id: string): Item[] {
        const tool = this.config.tools.get(id);
        const effect = tool && this.config.effects.get(tool.effectId);
        return tool?.targetMode === 'PLAYER_CHOSEN' ? this.activeItems.filter(item => targetEligible(this, effect, item)) : [];
    }

    toolReason(id: string): string {
        const tool = this.config.tools.get(id);
        if (!tool || !this.level) return '当前模式不可使用';
        if (this.mechanism('TOOL_RESTRICT')?.params.blockedToolIds.includes(id)) return '本关禁用';
        if (!this.data.toolStocks[id]) return '库存为 0';
        if ((this.data.toolUses[id] ?? 0) >= tool.maxUsePerLevel) return '已达本局上限';
        const effect = this.config.effects.get(tool.effectId);
        if (tool.targetMode === 'PLAYER_CHOSEN') return this.toolTargets(id).length ? '' : '没有可用目标';
        switch (effect.effectType) {
        case 'UNDO': return this.data.undo ? '' : '没有可撤回的点击';
        case 'SHUFFLE': return this.selectable.filter(item => !this.cookbookIngredientIds.has(item.instanceId)).length >= 2 ? '' : '至少需要两个可选食材';
        case 'EXPAND': return this.data.capacity < Math.min(effect.params.cap, this.config.number('maxTrayCapacity')) ? '' : '已达槽位上限';
        case 'HINT': return this.hint() ? '' : '没有可行的料理方向';
        case 'MOVE_ADD': return this.level.moveLimit ? '' : '本关没有步数限制';
        default: return '当前效果不可用';
        }
    }

    useTool(id: string, targetId?: string, revision = this.data.revision): boolean {
        const tool = this.config.tools.get(id);
        if (!this.open || revision !== this.data.revision || this.toolReason(id) ||
            (tool.targetMode === 'PLAYER_CHOSEN' && !this.toolTargets(id).some(item => item.instanceId === targetId))) return false;
        this.events.length = 0;
        this.data.state = 'EFFECT_RESOLVING';
        this.ensureChain();
        const effect = this.config.effects.get(tool.effectId);
        const changed = executeEffect(this, effect, 'ON_TOOL_USE', targetId);
        if (changed) {
            if (tool.consumeOnSuccess) this.data.toolStocks[id]--;
            this.data.toolUses[id] = (this.data.toolUses[id] ?? 0) + 1;
            this.data.undo = null;
            this.touch();
            this.emit('ToolUsed', { effectId: effect.effectId, message: effect.effectType === 'HINT' ? this.hint() : tool.name + '已生效' });
        }
        this.settle();
        return changed;
    }

    useStation(id: string, instanceId: string, revision: number): boolean {
        if (!this.open || revision !== this.data.revision) return false;
        const station = this.rules.stationMechanisms.find(row => row.mechanismId === id);
        if (!this.rules.stationTargets(station).some(item => item.instanceId === instanceId)) return false;
        this.begin('EFFECT_RESOLVING');
        this.ensureChain();
        const used = this.rules.stationUse(station, instanceId);
        this.settle();
        return used;
    }

    selectSection(section: number): boolean {
        if (!this.open || !this.rules.selectSection(section)) return false;
        this.events.length = 0;
        this.settle();
        return true;
    }

    hint(): string {
        if (this.candidates().length) return '收集槽中有可确认的料理配方';
        const nearby = this.selectable.find(item => this.config.item(item.configId).canBeRecipeInput &&
            this.recipes.scan([...this.data.tray, { ...item, blockedBy: [] }], this.data.revision).length > 0);
        return nearby ? '可以试试收集' + this.config.item(nearby.configId).name : '';
    }

    tick(seconds: number): void {
        if (!this.open || !Number.isFinite(this.secondsLeft) || this.secondsLeft <= 0) return;
        this.data.elapsed += seconds;
        if (this.secondsLeft <= 0) {
            this.events.length = 0;
            this.settle();
        }
    }

    applyState(item: Item, add?: string, remove?: string): boolean {
        if (add === 'SPOILED' && item.guard > 0) return false;
        const group = this.config.states.get(add)?.exclusiveGroup;
        const ids = item.stateIds.filter(id => id !== remove && (!group || this.config.states.get(id).exclusiveGroup !== group));
        if (add && !ids.includes(add)) ids.push(add);
        if (JSON.stringify(ids.slice().sort()) === JSON.stringify(item.stateIds.slice().sort())) return false;
        item.stateIds = ids;
        this.touch();
        this.emit('StateChanged', { items: [item], message: add ? this.config.states.get(add).name : '状态已解除' });
        return true;
    }

    removeTray(ids: string[]): void {
        this.data.tray = this.data.tray.filter(item => !ids.includes(item.instanceId));
        this.touch();
    }

    clearItems(items: Item[], countAsClear = true): boolean {
        if (!items.length) return false;
        const trayIds = items.filter(item => this.data.tray.includes(item)).map(item => item.instanceId);
        if (trayIds.length) this.removeTray(trayIds);
        for (const item of items) if (!trayIds.includes(item.instanceId)) item.removed = true;
        this.touch();
        if (countAsClear) this.emit('EffectCleared', { items });
        return true;
    }

    undo(): boolean {
        const undo = this.data.undo;
        const board = undo && this.data.board.find(item => item.instanceId === undo.instanceId);
        if (!board || !this.data.tray.some(item => item.instanceId === board.instanceId)) return false;
        this.removeTray([board.instanceId]);
        board.removed = false;
        this.data.moves -= this.moveCost;
        this.data.turns--;
        this.data.anchor = undo.anchor;
        return true;
    }

    random(offset = 0): number {
        let seed = ((this.level?.seed ?? 20261127) ^ Math.imul(this.data.eventNumber + 1 + offset, 2654435761)) >>> 0;
        seed = Math.imul(seed ^ (seed >>> 16), 2246822507);
        return ((seed ^ (seed >>> 13)) >>> 0) / 4294967296;
    }

    private begin(state: State): void {
        this.events.length = 0;
        this.data.undo = null;
        this.data.state = state;
    }

    createItem(configId: string): Item {
        const sequence = ++this.data.sequence;
        return { instanceId: this.data.sessionId + '-item-' + sequence, configId,
            stateIds: [...this.config.item(configId).defaultStates], sequence, layer: 0, x: 0, y: 0,
            blockedBy: [], locked: false, protected: false, removed: false };
    }

    private advanceTurn(): void {
        for (const item of this.activeItems) {
            if (item.freeze > 0 && --item.freeze === 0)
                this.queue.enqueue('E_THAW', 'ON_LEVEL_EVENT', item.instanceId, item.instanceId);
        }
        this.rules.onClick();
        if (this.queue.length) this.resolveQueue();
        for (const item of this.activeItems) if (item.guard > 0) item.guard--;
    }

    enqueueEffect(id: string, targetId: string): void {
        this.queue.enqueue(id, 'ON_LEVEL_EVENT', targetId, targetId);
    }

    private resolveQueue(): boolean {
        this.data.state = 'EFFECT_RESOLVING';
        return this.queue.drain();
    }

    resolveTriples(): void {
        let matched = this.recipes.triple(this.data.tray);
        while (matched.length) {
            this.removeTray(matched.map(item => item.instanceId));
            this.emit('MatchResolved', { items: matched, message: '三同消除 · ' + this.config.item(matched[0].configId).name });
            this.data.matchCount++;
            this.rules.match(matched[0].configId);
            matched = this.recipes.triple(this.data.tray);
        }
    }

    private showPairHint(): void {
        const pair = this.pairs().find(row => row.config.actionType === 'HINT');
        if (!pair) return;
        this.data.pairUses[pair.id] = (this.data.pairUses[pair.id] ?? 0) + 1;
        this.emit('PairHint', { message: pair.config.feedback });
    }

    private settle(): void {
        this.data.state = 'RESOLVING_MATCH';
        this.resolveTriples();
        if (this.config.contentVersion === 'V1.1') this.showPairHint();
        this.data.state = 'CHECK_RESULT';
        if (!this.level) {
            this.data.state = this.candidates().length ? 'RECIPE_OFFER' : 'PLAYER_INPUT';
            return;
        }
        this.rules.readyForResult();
        const boardEmpty = !this.remainingBoard.length;
        if (boardEmpty && this.objectives.some(goal => goal.type === 'CLEAR_BOARD' && !this.data.progress[goal.objectiveId]))
            this.emit('BoardCleared');
        if (this.objectives.some(goal => goal.type === 'CHAIN_CRAFT' &&
            this.data.progress[goal.objectiveId] < goal.count && this.data.chainRecipes.length >= goal.count))
            this.endChain();
        if (this.objectives.every(goal => !goal.required || this.data.progress[goal.objectiveId] >= goal.count) &&
            (!this.eventGoal || this.data.matchCount >= this.eventGoal.groups) &&
            (!this.level.requireBoardEmpty || boardEmpty)) {
            this.endChain();
            this.data.state = 'WIN';
            return;
        }
        const offers = this.candidates().length > 0;
        this.data.state = offers ? 'RECIPE_OFFER' : 'PLAYER_INPUT';
        if (offers) return;
        const full = this.data.tray.length >= this.data.capacity;
        const outOfMoves = this.movesLeft < this.moveCost;
        const outOfTime = this.secondsLeft <= 0;
        if (!full && !outOfMoves && !outOfTime && this.selectable.length) return;
        const rescue = ['TOOL_UNDO', 'TOOL_THAW', 'TOOL_COOK', 'TOOL_REMOVE', 'TOOL_DELIVER',
            'TOOL_EXPAND', 'TOOL_MOVE'].some(id => !this.toolReason(id) && (
            (id === 'TOOL_MOVE' && outOfMoves && !outOfTime && !boardEmpty) ||
            (id === 'TOOL_UNDO' && !outOfTime) ||
            ((id === 'TOOL_REMOVE' || id === 'TOOL_DELIVER' || id === 'TOOL_EXPAND') &&
                full && !outOfMoves && !outOfTime && this.selectable.length > 0) ||
            ((id === 'TOOL_COOK' || id === 'TOOL_THAW') && this.toolTargets(id).some(item =>
                this.data.tray.includes(item) || (!full && !outOfMoves && !outOfTime && !this.blocked(item))))
        ));
        const pairRescue = this.pairs().some(pair => pair.config.effectId &&
            this.config.effects.get(pair.config.effectId)?.effectType === 'TRANSFORM' &&
            !this.data.effectKeys.includes(JSON.stringify([pair.sourceId, pair.config.effectId, this.data.chainId])) &&
            (this.data.effectUses[pair.config.effectId] ?? 0) < this.config.effects.get(pair.config.effectId).maxTriggerPerLevel);
        const canReveal = this.selectable.some(item => this.rules.clickBox(item));
        const usableStation = this.rules.stationMechanisms.some(row => this.rules.stationTargets(row).length);
        if (rescue || pairRescue || canReveal || usableStation || (!full && !outOfMoves && !outOfTime && this.rules.canSwitchSection())) return;
        this.endChain();
        this.data.state = 'FAIL';
        this.data.failReason = outOfTime ? '实验时间已用完' : outOfMoves ? '可用步数已用完' :
            full ? '收集槽已满，当前组合无法继续' :
            this.eventGoal && this.data.matchCount < this.eventGoal.groups ?
                '还需完成 ' + (this.eventGoal.groups - this.data.matchCount) + ' 组三同。' +
                    (this.level.levelId === 'DARK_01' ? '做糖霜蒜山前，先留一瓣蒜。' : '') :
                boardEmpty ? '棋盘已空，订单尚未完成' : '棋盘没有可选食材';
    }
}


import type { Effect } from './Config';
import type { Game } from './Game';
import type { Item } from './Recipes';

interface Pending { id: string; trigger: string; source: string; target?: string; depth: number; }

export class EffectQueue {
    private pending: Pending[] = [];
    get length(): number { return this.pending.length; }

    constructor(private readonly game: Game) {}

    enqueue(id: string, trigger: string, source: string, target?: string, depth = 0): void {
        this.pending.push({ id, trigger, source, target, depth });
    }

    drain(): boolean {
        const game = this.game;
        const data = game.data;
        const limits = game.mechanism('EFFECT_QUEUE')?.params;
        const maxDepth = limits?.depth ?? game.config.number('maxChainDepth');
        const limit = limits?.maxEvents ?? game.config.number('maxEventsPerAction');
        let count = 0;
        let changed = false;
        while (this.pending.length && count < limit) {
            const entry = this.pending.shift();
            const effect = game.config.effects.get(entry.id);
            const key = JSON.stringify([entry.source, entry.id, data.chainId]);
            if (entry.depth > maxDepth || data.effectKeys.includes(key) ||
                !effect?.triggerTypes.includes(entry.trigger) ||
                (data.effectUses[entry.id] ?? 0) >= effect.maxTriggerPerLevel) continue;
            data.effectKeys.push(key);
            count++;
            if (!executeEffect(game, effect, entry.trigger, entry.target)) continue;
            data.effectUses[entry.id] = (data.effectUses[entry.id] ?? 0) + 1;
            game.emit('EffectResolved', { effectId: entry.id, message: effect.name });
            game.rules.rewardDepth(entry.depth);
            changed = true;
        }
        if (this.pending.length) game.emit('EffectLimitReached', { amount: count });
        this.pending = [];
        return changed;
    }
}

export function targetEligible(game: Game, effect: Effect, item: Item): boolean {
    if (!effect || item.locked || item.removed) return false;
    const onTray = game.data.tray.includes(item);
    const cfg = game.config.item(item.configId);
    const p = effect.params;
    switch (effect.effectType) {
    case 'TRAY_REMOVE': return onTray && (p.allowDish || cfg.itemType === 'INGREDIENT');
    case 'DELIVER_DISH': return onTray && cfg.itemType === 'DISH' && (p.allowIntermediate || !cfg.canBeRecipeInput);
    case 'UNFREEZE': return item.stateIds.includes(p.remove);
    case 'COOK': return cfg.itemType === 'INGREDIENT' && p.from.some(id => item.stateIds.includes(id)) &&
        !item.stateIds.some(id => ['FROZEN', 'SPOILED'].includes(id));
    case 'STATE_GUARD': return cfg.itemType === 'INGREDIENT' && !item.stateIds.includes(p.state) && !item.guard;
    case 'TRANSFORM': return !(p.excludeStates ?? []).some(id => item.stateIds.includes(id)) &&
        (!p.from || p.from.some(id => item.stateIds.includes(id)));
    case 'BOARD_REVEAL': return !onTray;
    default: return false;
    }
}

export function executeEffect(game: Game, effect: Effect, trigger: string, targetId?: string): boolean {
    const p = effect.params;
    const data = game.data;
    const target = game.activeItems.find(item => item.instanceId === targetId);
    const selectable = game.selectable.slice().sort((a, b) => a.instanceId.localeCompare(b.instanceId));
    switch (effect.effectType) {
    case 'CLEAR_AREA':
    case 'CLEAR_ROW': {
        const anchor = data.anchor ?? (p.anchorFallback === 'FIRST_SELECTABLE' ? selectable[0] : null);
        if (!anchor) return false;
        const pool = p.excludeBlocked ? selectable : game.remainingBoard;
        return game.clearItems(pool.filter(item => !item.protected && !item.locked &&
            game.config.item(item.configId).itemType === 'INGREDIENT' &&
            (effect.effectType === 'CLEAR_ROW' ? item.y === anchor.y :
                item.layer === anchor.layer && Math.abs(item.x - anchor.x) + Math.abs(item.y - anchor.y) <= p.radius * game.config.gridUnitsPerTile))
            .sort((a, b) => a.instanceId.localeCompare(b.instanceId)).slice(0, p.maxTargets));
    }
    case 'FREEZE': {
        const pool = selectable.filter(item => !item.protected && game.config.item(item.configId).itemType === 'INGREDIENT' &&
            (!p.excludeGoalCritical || !game.objectives.some(goal => {
                if (!goal.required || game.data.progress[goal.objectiveId] >= goal.count) return false;
                const recipeId = game.config.items.get(goal.targetId)?.recipeId;
                return goal.targetId === item.configId ||
                    game.config.slots.get(recipeId)?.some(slot => game.recipes.accepts(slot, item));
            })));
        const count = Math.min(p.count, pool.length, Math.max(0, selectable.length - 1));
        for (let i = 0; i < count; i++) {
            const [item] = pool.splice(Math.floor(game.random(i) * pool.length), 1);
            if (game.applyState(item, p.state)) item.freeze = p.durationTurns;
        }
        return count > 0;
    }
    case 'CHAIN_MATCH': game.resolveTriples(); return p.count > 0;
    case 'SCORE': data.score += p.bonus; return true;
    case 'TRANSFORM':
    case 'UNFREEZE':
    case 'COOK': {
        const item = target ?? (effect.targetMode === 'BOARD_SELECTABLE' ? selectable[0] : null);
        if (!item || !targetEligible(game, effect, item)) return false;
        const scope = game.data.tray.includes(item) ? 'TRAY' : 'BOARD';
        const rules = game.config.transitions.get(effect.effectId)?.filter(rule => rule.trigger === trigger) ?? [];
        const allowed = rules.some(rule => (rule.fromState === '*' || item.stateIds.includes(rule.fromState)) &&
            [scope, 'BOARD_OR_TRAY', 'PAIR_TARGET'].includes(rule.targetScope));
        if (rules.length && !allowed && !(effect.effectType === 'COOK' && item.stateIds.includes('NORMAL'))) return false;
        const changed = game.applyState(item, p.add ?? p.state, p.remove);
        if (changed && effect.effectType === 'UNFREEZE') item.freeze = 0;
        return changed;
    }
    case 'TRAY_REMOVE':
    case 'DELIVER_DISH':
        return !!target && targetEligible(game, effect, target) && game.clearItems([target], !!p.countAsClear);
    case 'SHUFFLE':
        for (let i = selectable.length - 1; i >= 0; i--)
            if (game.cookbookIngredientIds.has(selectable[i].instanceId)) selectable.splice(i, 1);
        if (selectable.length < 2) return false;
        for (let i = selectable.length - 1; i > 0; i--) {
            const j = Math.floor(game.random(i) * (i + 1));
            const a = selectable[i], b = selectable[j];
            if (game.config.contentVersion === 'V1.0') {
                [a.x, b.x] = [b.x, a.x];
                [a.y, b.y] = [b.y, a.y];
            } else {
                // Keep the physical slots and all blocker references stationary.
                [a.ingredientFrom, b.ingredientFrom] = [b.ingredientFrom ?? b.instanceId, a.ingredientFrom ?? a.instanceId];
                [a.configId, b.configId] = [b.configId, a.configId];
                [a.stateIds, b.stateIds] = [b.stateIds, a.stateIds];
                [a.freeze, b.freeze] = [b.freeze, a.freeze];
                [a.guard, b.guard] = [b.guard, a.guard];
            }
        }
        return true;
    case 'UNDO': return game.undo();
    case 'EXPAND':
        data.capacity = Math.min(data.capacity + p.delta, p.cap, game.config.number('maxTrayCapacity'));
        return true;
    case 'HINT': return !!game.hint();
    case 'MOVE_ADD': data.extraMoves += p.delta; return true;
    case 'STATE_GUARD':
        if (!target || !targetEligible(game, effect, target)) return false;
        target.guard = p.durationTurns;
        return true;
    case 'BOARD_REVEAL':
        if (!target || !targetEligible(game, effect, target)) return false;
        target.removed = true;
        game.touch();
        return true;
    default: return false;
    }
}


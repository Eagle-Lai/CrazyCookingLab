import { Collection, Config, Level, ModeId } from './Config';
import { copy, Game, LevelMode, Snapshot } from './Game';

export interface Settings {
    musicOn: boolean; sfxOn: boolean; hapticsOn: boolean; masterVolume: number;
    reducedMotion: boolean; tutorialEnabled: boolean; highContrast: boolean;
}
interface Completion { mode: ModeId; bestStars: number; bestScore: number; }
export interface Profile {
    schemaVersion: 2;
    finishedEpoch?: number;
    selectedTab: 'home' | 'book';
    completedLevels: Record<string, Completion>;
    discoveredDishIds: string[];
    journalRewards: Record<string, { levelId: string; sessionId: string }>;
    journalHints: Record<string, 1 | 2>;
    tutorialFlags: Record<string, 'done' | 'skipped'>;
    tutorialBuilds?: string[];
    processedResultIds: string[];
    settings: Settings;
    active: Snapshot | null;
    legacyActive: boolean;
}
export interface CommitResult {
    discoveries: string[];
    journals: string[];
    firstWin: boolean;
}
export interface Storage { getItem(key: string): string | null; setItem(key: string, value: string): void; }

export const PROFILE_KEY = 'crazy-cooking.profile.v1.1';
const OLD_KEY = 'crazy-cooking.profile.v1';
const defaults = (): Profile => ({
    schemaVersion: 2, selectedTab: 'home', completedLevels: {}, discoveredDishIds: [], journalRewards: {},
    journalHints: {}, tutorialFlags: {}, processedResultIds: [], active: null, legacyActive: false,
    settings: { musicOn: true, sfxOn: true, hapticsOn: false, masterVolume: 0.8,
        reducedMotion: false, tutorialEnabled: true, highContrast: false },
});

function record(value: unknown): value is Record<string, any> {
    return !!value && typeof value === 'object' && !Array.isArray(value);
}
function strings(value: unknown): value is string[] {
    return Array.isArray(value) && value.every(id => typeof id === 'string' && id.length > 0) &&
        new Set(value).size === value.length;
}
function settings(values: unknown): Settings {
    const result = defaults().settings;
    if (!record(values)) return result;
    for (const key of ['musicOn', 'sfxOn', 'hapticsOn', 'reducedMotion', 'tutorialEnabled', 'highContrast'] as const)
        if (typeof values[key] === 'boolean') result[key] = values[key];
    if (typeof values.masterVolume === 'number' && Number.isFinite(values.masterVolume) &&
        values.masterVolume >= 0 && values.masterVolume <= 1) result.masterVolume = values.masterVolume;
    return result;
}
function validCompletion(value: unknown): value is Completion {
    return record(value) && Number.isInteger(value.bestStars) && value.bestStars >= 1 && value.bestStars <= 3 &&
        Number.isSafeInteger(value.bestScore) && value.bestScore >= 0;
}
const emptyResult = (): CommitResult => ({ discoveries: [], journals: [], firstWin: false });

export class Progress {
    profile = defaults();
    readError = false;
    damaged = false;
    private lastRaw: string | null = null;
    private damagedKey = PROFILE_KEY;
    private damagedRaw: string | null = null;
    backup: Profile | null = null;
    readonly darkLevels: Level[];
    readonly mainLevels: Level[];

    constructor(private readonly storage: Storage, readonly config: Config) {
        this.darkLevels = config.levelsByMode.get('DARK') ??
            config.levels.filter(level => config.objectives.get(level.levelId)?.some(goal => goal.type === 'CRAFT_DARK_DISH'));
        this.mainLevels = config.levelsByMode.get('MAIN') ?? config.levels;
        try {
            const raw = storage.getItem(PROFILE_KEY);
            if (raw !== null) {
                try { this.profile = this.read(JSON.parse(raw)); }
                catch (error) { this.markDamaged(PROFILE_KEY, raw); throw error; }
                this.lastRaw = raw;
                return;
            }
            if (config.contentVersion === 'V1.0') return;
            const legacy = storage.getItem(OLD_KEY);
            if (legacy !== null) {
                let parsed: unknown;
                try { parsed = JSON.parse(legacy); }
                catch (error) { this.markDamaged(OLD_KEY, legacy); throw error; }
                this.migrate(parsed, legacy);
            }
        } catch (error) {
            this.readError = true;
            console.warn('读取研究所存档失败', error);
        }
    }

    private markDamaged(key: string, raw: string): void {
        this.damaged = true;
        this.damagedKey = key;
        this.damagedRaw = raw;
        const backup = this.storage.getItem(PROFILE_KEY + '.backup');
        if (backup) {
            try { this.backup = this.read(JSON.parse(backup)); } catch { this.backup = null; }
        }
    }

    recover(currentBuild?: string): void {
        if (!this.damaged || this.storage.getItem(this.damagedKey) !== this.damagedRaw ||
            (this.damagedKey !== PROFILE_KEY && this.storage.getItem(PROFILE_KEY) !== null))
            throw new Error('档案已变化，请重新读取');
        this.storage.setItem(PROFILE_KEY + '.damaged', this.damagedRaw);
        const restored = this.backup ?? defaults();
        if (!this.backup && currentBuild) restored.tutorialBuilds = [currentBuild];
        this.write(restored);
        this.readError = this.damaged = false;
    }

    private migrate(old: unknown, raw: string): void {
        if (!record(old) || old.schemaVersion !== 1 || !record(old.completedLevels) ||
            !Object.values(old.completedLevels).every(validCompletion) || !strings(old.discoveredRecipeIds) ||
            !strings(old.processedResultIds) || !record(old.tutorialFlags) ||
            (old.active !== null && (!record(old.active) || typeof old.active.levelId !== 'string' ||
                typeof old.active.configVersion !== 'string' || typeof old.active.sessionId !== 'string'))) {
            this.markDamaged(OLD_KEY, raw);
            throw new Error('旧存档结构不完整');
        }
        const next = defaults();
        next.settings = settings(old.settings);
        next.selectedTab = old.selectedTab === 'book' ? 'book' : 'home';
        next.legacyActive = old.active !== null;
        this.write(next);
    }

    private read(value: unknown): Profile {
        if (!record(value) || value.schemaVersion !== 2 ||
            (value.finishedEpoch !== undefined && !(Number.isSafeInteger(value.finishedEpoch) && value.finishedEpoch >= 0)) ||
            !record(value.completedLevels) || !strings(value.discoveredDishIds) ||
            !record(value.journalRewards) || !record(value.journalHints) || !record(value.tutorialFlags) ||
            (value.tutorialBuilds !== undefined && !strings(value.tutorialBuilds)) ||
            !strings(value.processedResultIds) || typeof value.legacyActive !== 'boolean' ||
            (value.active !== null && !record(value.active)) ||
            !value.discoveredDishIds.every(id => this.config.items.get(id)?.itemType === 'DISH') ||
            !Object.entries(value.completedLevels).every(([id, entry]) =>
                validCompletion(entry) && this.config.levelIndex.has(id) &&
                entry.mode === (this.config.levelIndex.get(id).mode ?? 'MAIN')) ||
            !Object.entries(value.journalRewards).every(([id, entry]) => record(entry) &&
                this.config.journals.get(id)?.rewardLevelId === entry.levelId &&
                !!value.completedLevels[entry.levelId] && typeof entry.sessionId === 'string' &&
                value.processedResultIds.includes(entry.sessionId)) ||
            !Object.entries(value.journalHints).every(([id, hint]) => this.config.journals.has(id) && (hint === 1 || hint === 2)) ||
            !Object.values(value.tutorialFlags).every(flag => flag === 'done' || flag === 'skipped'))
            throw new Error('存档字段或内容引用错误');
        return { ...value, settings: settings(value.settings),
            selectedTab: value.selectedTab === 'book' ? 'book' : 'home' } as Profile;
    }

    private write(next: Profile): void {
        const raw = JSON.stringify(next);
        if (this.lastRaw !== null) this.storage.setItem(PROFILE_KEY + '.backup', this.lastRaw);
        this.storage.setItem(PROFILE_KEY, raw);
        this.lastRaw = raw;
        this.profile = next;
    }

    update(change: (next: Profile) => void): void {
        if (this.readError) throw new Error('本地存档无法读取');
        if (this.storage.getItem(PROFILE_KEY) !== this.lastRaw) throw new Error('档案已由其他窗口更新，请重新进入');
        const next = copy(this.profile);
        change(next);
        this.write(next);
    }

    registerTutorialBuild(build: string, firstLevelFlag: string): boolean {
        if (this.profile.tutorialBuilds?.includes(build)) return false;
        // Fresh installs keep the existing first-level introduction. A persisted pre-versioning
        // profile is already upgrading, even if the player never finished the first level.
        const upgrading = this.lastRaw !== null;
        this.update(next => {
            (next.tutorialBuilds ??= []).push(build);
            // Reserve the presentation before returning to the UI, including if the app is
            // closed while reading. Completing the last chapter can still mark it as done.
            if (upgrading) next.tutorialFlags[firstLevelFlag] ??= 'skipped';
        });
        return upgrading;
    }

    discoveredDish(id: string): boolean { return this.profile.discoveredDishIds.includes(id); }
    discovered(recipeId: string): boolean {
        return this.discoveredDish(this.config.recipes.get(recipeId)?.outputDishId);
    }
    received(journalId: string): boolean { return !!this.profile.journalRewards[journalId]; }
    hint(journalId: string): 0 | 1 | 2 { return this.profile.journalHints[journalId] ?? 0; }
    reveal(journalId: string, layer: 1 | 2): void {
        if (this.config.journals.has(journalId) && this.hint(journalId) < layer)
            this.update(next => { next.journalHints[journalId] = layer; });
    }
    collectionCount(collection: Collection): number {
        return this.profile.discoveredDishIds.filter(id => this.config.items.get(id)?.collection === collection).length;
    }
    cuisineCounts(id: string): { total: number; found: number; rare: number; seal: boolean; folio: boolean } {
        const cuisine = this.config.cuisines.get(id);
        const cards = this.config.menuByCuisine.get(id) ?? [];
        const found = cards.filter(card => this.discoveredDish(card.dishId));
        const rare = found.filter(card => card.discovery === '寻艺').length;
        return { total: cards.length, found: found.length, rare,
            seal: found.length >= cuisine.sealCount, folio: rare >= cuisine.folioCount };
    }
    get rareCount(): number {
        return Array.from(this.config.journalsByDish.keys()).filter(id => this.discoveredDish(id)).length;
    }
    get revisit(): boolean { return this.rareCount >= (this.config.albumRules.get('REVISIT')?.requiredCount ?? Infinity); }

    get current(): Level {
        return this.mainLevels.find(level => !this.profile.completedLevels[level.levelId]) ??
            this.mainLevels[this.mainLevels.length - 1];
    }
    get mainComplete(): boolean { return this.mainLevels.every(level => !!this.profile.completedLevels[level.levelId]); }
    isUnlocked(id: string, requested?: ModeId | LevelMode): boolean {
        const level = this.config.levelIndex.get(id);
        if (!level || !this.config.levels.includes(level)) return false;
        const mode = requested === 'campaign' ? 'MAIN' : requested === 'dark' ? 'DARK' : requested;
        if (!level.mode) {
            if (mode === 'DARK') return this.darkLevels.includes(level);
            return this.mainLevels.find(row => !this.profile.completedLevels[row.levelId]) === level ||
                !!this.profile.completedLevels[id];
        }
        return !mode || mode === level.mode;
    }

    newGame(levelId: string | null, sessionId: string, snapshot?: Snapshot, cookbookDishId?: string): Game {
        if (levelId && !this.isUnlocked(levelId, snapshot?.mode)) throw new Error('关卡尚未开放 ' + levelId);
        const game = new Game(this.config, levelId, sessionId, snapshot, id => this.discoveredDish(id), cookbookDishId);
        if (levelId && !snapshot) game.data.sessionEpoch = (this.profile.finishedEpoch ?? 0) + 1;
        return game;
    }
    restore(snapshot: Snapshot): Game {
        if (!snapshot.levelId || !['PLAYER_INPUT', 'RECIPE_OFFER'].includes(snapshot.state) ||
            (snapshot.sessionEpoch !== undefined && snapshot.sessionEpoch <= (this.profile.finishedEpoch ?? 0)) ||
            (snapshot.sessionEpoch === undefined && this.profile.finishedEpoch &&
                this.profile.active?.sessionId !== snapshot.sessionId) ||
            this.profile.processedResultIds.includes(snapshot.sessionId)) throw new Error('没有可继续的关卡');
        return this.newGame(snapshot.levelId, snapshot.sessionId, snapshot);
    }
    stars(game: Game): number {
        const clean = Object.values(game.data.toolUses).every(count => count === 0);
        return clean ? (game.data.peak < game.data.capacity ? 3 : 2) : 1;
    }

    commit(game: Game, replaceSessionId?: string): CommitResult {
        const snapshot = game.snapshot();
        const result = emptyResult();
        if (game.level) {
            if ((this.profile.finishedEpoch && snapshot.sessionEpoch === undefined &&
                this.profile.active?.sessionId !== snapshot.sessionId) || this.profile.processedResultIds.includes(snapshot.sessionId) ||
                (snapshot.sessionEpoch !== undefined && snapshot.sessionEpoch <= (this.profile.finishedEpoch ?? 0))) return result;
            const active = this.profile.active;
            if (active && active.sessionId !== snapshot.sessionId && active.sessionId !== replaceSessionId)
                throw new Error('另一个关卡仍有进行中的记录');
        }
        result.discoveries = Array.from(new Set(game.events.filter(event => event.type === 'CraftResolved')
            .map(event => event.dishId).filter(id => this.config.items.get(id)?.itemType === 'DISH' && !this.discoveredDish(id))));
        if (!game.level && !result.discoveries.length) return result;
        this.update(next => {
            next.discoveredDishIds.push(...result.discoveries);
            if (!game.level) return;
            next.active = game.open ? snapshot : null;
            next.legacyActive = false;
            if (snapshot.state !== 'WIN') return;
            const id = snapshot.levelId;
            const previous = next.completedLevels[id];
            result.firstWin = !previous;
            next.completedLevels[id] = {
                mode: game.level.mode ?? 'MAIN',
                bestStars: Math.max(previous?.bestStars ?? 0, this.stars(game)),
                bestScore: Math.max(previous?.bestScore ?? 0, snapshot.score),
            };
            if (snapshot.sessionEpoch) next.finishedEpoch = snapshot.sessionEpoch;
            next.processedResultIds.push(snapshot.sessionId);
            const rewards = new Set(Object.values(next.journalRewards).map(entry => entry.sessionId));
            if (next.processedResultIds.length > 128 + rewards.size) {
                next.processedResultIds = [...new Set([...rewards, ...next.processedResultIds.slice(-128)])];
            }
            if (!result.firstWin) return;
            const journal = this.config.journalsByLevel.get(id);
            if (journal && !next.journalRewards[journal.id]) {
                next.journalRewards[journal.id] = { levelId: id, sessionId: snapshot.sessionId };
                result.journals.push(journal.id);
            }
        });
        return result;
    }
}

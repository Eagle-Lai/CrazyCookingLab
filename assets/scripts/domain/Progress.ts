import { Config, Level } from './Config';
import { copy, Game, LevelMode, Snapshot } from './Game';
export interface Settings {
    musicOn: boolean; sfxOn: boolean; hapticsOn: boolean; masterVolume: number;
    reducedMotion: boolean; tutorialEnabled: boolean; highContrast: boolean;
}
export interface Profile {
    schemaVersion: 1;
    selectedTab: 'home' | 'book';
    completedLevels: Record<string, { bestStars: number; bestScore: number }>;
    discoveredRecipeIds: string[];
    tutorialFlags: Record<string, 'done' | 'skipped'>;
    processedResultIds: string[];
    settings: Settings;
    active: Snapshot | null;
}
export interface Storage { getItem(key: string): string | null; setItem(key: string, value: string): void; }
const KEY = 'crazy-cooking.profile.v1';
const defaults = (): Profile => ({
    schemaVersion: 1, selectedTab: 'home', completedLevels: {}, discoveredRecipeIds: [], tutorialFlags: {}, processedResultIds: [],
    settings: { musicOn: true, sfxOn: true, hapticsOn: false, masterVolume: 0.8,
        reducedMotion: false, tutorialEnabled: true, highContrast: false }, active: null,
});

export class Progress {
    profile = defaults();
    readError = false;
    readonly darkLevels: Level[];
    constructor(private readonly storage: Storage, readonly config: Config) {
        this.darkLevels = config.levels.filter(level =>
            config.objectives.get(level.levelId).some(goal => goal.type === 'CRAFT_DARK_DISH'));
        try {
            const raw = storage.getItem(KEY);
            if (!raw) return;
            const stored = JSON.parse(raw) as Profile;
            if (stored.schemaVersion !== 1 || !Array.isArray(stored.discoveredRecipeIds) ||
                !Array.isArray(stored.processedResultIds) || !stored.completedLevels || !stored.tutorialFlags)
                throw new Error('存档格式错误');
            this.profile = { ...stored, selectedTab: stored.selectedTab === 'book' ? 'book' : 'home',
                settings: { ...defaults().settings, ...stored.settings } };
        } catch (error) {
            this.readError = true;
            console.warn('读取研究所存档失败', error);
        }
    }

    update(change: (next: Profile) => void): void {
        if (this.readError) throw new Error('本地存档无法读取');
        const next = copy(this.profile);
        change(next);
        this.storage.setItem(KEY, JSON.stringify(next));
        this.profile = next;
    }

    discovered(id: string): boolean { return this.profile.discoveredRecipeIds.includes(id); }
    get current(): Level {
        return this.config.levels.find(level => !this.profile.completedLevels[level.levelId]) ??
            this.config.levels[this.config.levels.length - 1];
    }
    isUnlocked(id: string, mode: LevelMode = 'campaign'): boolean {
        if (mode === 'dark') return this.darkLevels.some(level => level.levelId === id);
        const i = this.config.levels.findIndex(level => level.levelId === id);
        return i >= 0 && (id === this.current.levelId || !!this.profile.completedLevels[id]);
    }
    stars(game: Game): number {
        const clean = Object.values(game.data.toolUses).every(count => count === 0);
        return clean ? (game.data.peak <= game.data.capacity - 1 ? 3 : 2) : 1;
    }

    commit(game: Game): string[] {
        const snapshot = game.snapshot();
        const newRecipes = snapshot.discoveries.filter(id => !this.discovered(id));
        if (!game.level && !newRecipes.length) return [];
        this.update(next => {
            next.discoveredRecipeIds.push(...newRecipes);
            if (!game.level) return;
            next.active = game.open ? snapshot : null;
            if (snapshot.state !== 'WIN' || next.processedResultIds.includes(snapshot.sessionId)) return;
            const previous = next.completedLevels[snapshot.levelId];
            next.completedLevels[snapshot.levelId] = {
                bestStars: Math.max(previous?.bestStars ?? 0, this.stars(game)),
                bestScore: Math.max(previous?.bestScore ?? 0, snapshot.score),
            };
            next.processedResultIds.push(snapshot.sessionId);
        });
        return newRecipes;
    }
}


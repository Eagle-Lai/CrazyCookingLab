import type { Config } from '../domain/Config';
import { Game } from '../domain/Game';
import { Progress, type CommitResult } from '../domain/Progress';
import type { LabApp, Overlay, Route } from './LabApp';
import { courses, type CourseMode, type PracticeTable } from './TutorialContent';

const levels: Record<PracticeTable, string> = {
    opening: 'LEVEL_001', shrimp: 'LEVEL_035', full: 'LEVEL_004', local: 'RT_XIANG_1_04', book: 'LEVEL_002', dark: 'DARK_03', fungus: 'LEVEL_005', prep: 'LEVEL_003',
};
const recipeIds: Partial<Record<PracticeTable, string>> = {
    opening: 'R_DISH_XIANG_01', shrimp: 'R_DISH_YUE_02', local: 'R_DISH_XIANG_11', book: 'R_DISH_XIANG_12', dark: 'R_LAB_05', fungus: 'R_DISH_LU_01',
};
const lastFull = 'T08_3', bookDish = 'DISH_XIANG_12', localRoute = 'RT_XIANG_1';

// Only the teaching deals change. Config's other read-only tables and the production rules are shared.
function practiceConfig(source: Config): Config {
    const seeds = new Map(source.seeds);
    const shortened = [levels.opening, levels.local, levels.dark, levels.fungus];
    for (const id of shortened) {
        const kept = seeds.get(id).filter(row => row.instanceId.startsWith(id + '_I'));
        const ids = new Set(kept.map(row => row.instanceId));
        seeds.set(id, kept.map(row => ({ ...row, blockedBy: row.blockedBy.filter(blocker => ids.has(blocker)) })));
    }
    const rows = source.levels.map(level => shortened.includes(level.levelId) || level.levelId === levels.shrimp ?
        { ...level, boardItemCount: seeds.get(level.levelId).length, toolStocks: { ...level.toolStocks,
            ...(level.levelId === levels.shrimp ? { TOOL_REMOVE: 1, TOOL_EXPAND: 1, TOOL_UNDO: 1 } : {}) } } : level);
    return Object.assign(Object.create(source), { seeds, levels: rows, levelIndex: new Map(rows.map(row => [row.levelId, row])) });
}

export class PracticeCourse {
    index = 0;
    table: PracticeTable;
    game: Game;
    readonly progress: Progress;
    readonly config: Config;
    victory: CommitResult;
    lastRecipe = '';
    target = '';
    inspected = '';
    private serial = 0;

    constructor(app: LabApp, readonly mode: CourseMode) {
        const memory = new Map<string, string>();
        this.config = practiceConfig(app.config);
        this.progress = new Progress({ getItem: key => memory.get(key) ?? null, setItem: (key, value) => { memory.set(key, value); } }, this.config);
        this.progress.profile.settings = { ...app.settings };
        this.start('opening');
    }
    get length() { return courses[this.mode].length; }
    get step() { return courses[this.mode][this.index]; }
    get recipe() {
        if (this.table === 'prep') return this.game.data.discoveries.includes('R_PREP_F83731C442') ? 'R_DISH_XIANG_20' : 'R_PREP_F83731C442';
        return recipeIds[this.table];
    }
    get offer() { return this.game.candidates().find(row => row.recipeId === this.recipe); }
    id(suffix: string): string {
        if (suffix === 'frozen') return this.game.remainingBoard.find(item => item.freeze > 0)?.instanceId;
        return levels[this.table] + '_' + (suffix === 'last' ? lastFull : suffix);
    }
    private start(table: PracticeTable, prepare = true): void {
        this.table = table;
        this.game = this.progress.newGame(levels[table], 'tutorial-' + (++this.serial), undefined, table === 'book' ? bookDish : table === 'prep' ? 'DISH_XIANG_20' : undefined);
        this.target = '';
        this.inspected = '';
        if (prepare && (table === 'full' || table === 'dark')) {
            const picks = table === 'full' ? ['T01_1', 'T02_1', 'T03_1', 'T04_1', 'T05_1', 'T09_1'] : ['I001', 'I002', 'I003'];
            for (const suffix of picks) if (!this.game.click(this.id(suffix))) throw Error('无效的教学备料 ' + suffix);
        }
    }
    advance(ids: string[] = [], revision = this.game.data.revision): boolean {
        const { command, gesture, focus } = this.step, g = this.game;
        if (command?.startsWith('start:')) this.start(command.slice(6) as PracticeTable);
        else if (command === 'take' && !g.click(this.id(focus.slice(5)))) return false;
        else if (command === 'stroke') {
            const expected = focus.slice(6).split(' ').map(id => this.id(id));
            if (ids.length !== expected.length || !expected.every(id => ids.includes(id)) || !g.collectStroke(ids, revision)) return false;
        } else if (command === 'craft') {
            const offer = this.offer;
            if (!offer || !g.craft(offer)) return false;
            this.lastRecipe = offer.recipeId;
            this.victory = this.progress.commit(g, this.progress.profile.active?.sessionId);
        } else if (command === 'selectTool') this.target = this.id(focus.slice(7));
        else if (command === 'remove' && !g.useTool('TOOL_REMOVE', this.target, revision)) return false;
        else if (command === 'expand' && !g.useTool('TOOL_EXPAND')) return false;
        else if (command === 'undo' && !g.useTool('TOOL_UNDO')) return false;
        else if (command === 'save') this.progress.commit(g, this.progress.profile.active?.sessionId);
        else if (command === 'resume') this.game = this.progress.restore(this.progress.profile.active);
        else if (command === 'restart') this.start(this.table, false);
        else if (command === 'hint1' || command === 'hint2')
            this.progress.reveal(this.config.journalsByDish.get(bookDish).id, command === 'hint1' ? 1 : 2);
        if (gesture === 'hold') this.inspected = this.id(focus.slice(5));
        if (command === 'take' && g.data.state === 'WIN') this.victory = this.progress.commit(g, this.progress.profile.active?.sessionId);
        this.index++;
        return true;
    }
    route(): Route {
        const { page, localList, level } = this.step;
        if (localList) return { id: page, mode: 'LOCAL', key: localList === 'tables' ? localRoute : undefined };
        if (page === 'UI05') return { id: page, key: levels[level ?? 'opening'] };
        if (page === 'UI16') return { id: page, result: { game: this.game, victory: this.victory,
            discoveryCount: this.game.data.newDishIds?.length ?? 0 } };
        if (page === 'UI20' || page === 'UI19') return { id: page, key: this.config.recipesByDish.get(bookDish).recipeId };
        if (page === 'UI22') return { id: page, key: 'order' };
        return { id: page };
    }
    overlay(): Overlay | undefined {
        const id = this.step.sheet;
        if (!id) return undefined;
        const key = id === 'UI30' ? this.inspected : id === 'UI26' ? 'TOOL_REMOVE' :
            id === 'UI10' ? this.lastRecipe : id === 'UI09' ? this.offer?.id : undefined;
        return { id, key };
    }
}

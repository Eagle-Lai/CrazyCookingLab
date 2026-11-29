import {
    _decorator, AudioClip, AudioSource, Component, EventKeyboard, input, Input, JsonAsset,
    KeyCode, Node, Prefab, profiler, ResolutionPolicy, resources, view,
} from 'cc';
import { Config, Level, Objective, Recipe, TABLES, TableName } from '../domain/Config';
import { Game, GameEvent, LevelMode, Snapshot } from '../domain/Game';
import { Progress } from '../domain/Progress';
import { Kit, View } from './Kit';
import { platform } from './Platform';
import { bindNavigation, fitFrontPage, renderPage } from './Pages';
import { renderGame } from './GameView';
import { renderSheet } from './Sheets';

const { ccclass, property } = _decorator;
export type PageId = 'UI01' | 'UI02' | 'UI03' | 'UI04' | 'UI05' | 'UI07' | 'UI14' | 'UI16' |
    'UI18' | 'UI19' | 'UI20' | 'UI21' | 'UI22' | 'UI24' | 'UI25' | 'UI28' | 'UI29';
export type SheetId = 'UI06' | 'UI08' | 'UI09' | 'UI10' | 'UI11' | 'UI13' | 'UI15' | 'UI17' | 'UI23' | 'UI26' | 'UI30';
export interface Route { id: PageId; key?: string; levelMode?: LevelMode; }
export interface Overlay { id: SheetId; key?: string; action?: () => void; }
import { categories } from './Presentation';
const load = <T extends JsonAsset | Prefab | AudioClip>(path: string, type: new () => T): Promise<T> =>
    new Promise((resolve, reject) => resources.load(path, type, (error, asset) => error ? reject(error) : resolve(asset)));

@ccclass('LabApp')
export class LabApp extends Component {
    @property(Node) uiRoot: Node = null;
    @property(Prefab) loadingScreen: Prefab = null;
    @property(Prefab) errorScreen: Prefab = null;
    kit: Kit;
    screen: View;
    config: Config;
    progress: Progress;
    session: Game | null = null;
    pages: Route[] = [{ id: 'UI01' }];
    sheets: Overlay[] = [];
    chapter = 0;
    bookCategory = '';
    bookSearch = '';
    bookScroll = 0;
    labCategory = '';
    labSearch = '';
    labScroll = 0;
    labFocus = new Set<string>();
    candidate = '';
    pair = '';
    toolTarget = '';
    toolRevision = 0;
    private feedbackSequence = 0;
    feedback = '';
    craftFeedback: GameEvent | null = null;
    animateItem = '';
    discovery: string[] = [];
    discoveryCount = 0;
    loading = false;
    loadedCount = 0;
    errorMessage = '';
    retry: () => void = () => {};
    restoredError = '';
    frozen = false;
    savePending = false;
    guideKey = '';
    private hideListener: () => void;
    private lastClock = 0;
    private music: AudioSource;
    private sound: AudioSource;
    private sfx = new Map<string, AudioClip>();

    get page(): Route { return this.pages[this.pages.length - 1]; }
    get settings() { return this.progress.profile.settings; }
    get canVibrate(): boolean { return platform.canVibrate; }

    onLoad(): void {
        view.setDesignResolutionSize(750, 1624, ResolutionPolicy.SHOW_ALL);
        profiler.hideStats();
        this.uiRoot ??= this.node.getChildByName('UIRoot');
        this.kit = new Kit(this.uiRoot, [this.loadingScreen, this.errorScreen]);
        view.on('canvas-resize', this.refit, this);
        this.hideListener = platform.lifecycle(() => this.hide(), () => this.show());
        input.on(Input.EventType.KEY_DOWN, this.onKey, this);
        this.music = this.node.addComponent(AudioSource);
        this.music.loop = true;
        this.sound = this.node.addComponent(AudioSource);
        this.render();
        void this.boot();
    }

    onDestroy(): void {
        view.off('canvas-resize', this.refit, this);
        input.off(Input.EventType.KEY_DOWN, this.onKey, this);
        this.hideListener?.();
        this.kit?.destroy();
    }

    private onKey(event: EventKeyboard): void {
        if (event.keyCode === KeyCode.ESCAPE && !this.frozen) this.back();
    }

    async boot(): Promise<void> {
        if (this.loading) return;
        this.loading = true;
        this.loadedCount = 0;
        this.pages = [{ id: 'UI01' }];
        this.render();
        try {
            const tables = await Promise.all(TABLES.map(async name => {
                const asset = await load('config/' + name, JsonAsset);
                this.loadedCount++;
                if (this.page.id === 'UI01') renderPage(this);
                return [name, asset.json];
            }));
            this.config = new Config(Object.fromEntries(tables) as Record<TableName, unknown[]>);
            await this.kit.load();
            this.progress = new Progress(platform.storage, this.config);
            this.pages = [{ id: this.progress.profile.selectedTab === 'book' ? 'UI18' : 'UI02' }];
            if (this.progress.profile.active) {
                const s = this.progress.profile.active;
                try { new Game(this.config, s.levelId, s.sessionId, s); }
                catch { this.restoredError = '本次实验记录和当前版本不兼容。'; }
                this.pages.push({ id: 'UI24' });
            }
            for (const key of ['tap', 'match', 'craft', 'discover', 'ambient']) {
                void load('audio/' + key, AudioClip).then(clip => {
                    if (!this.isValid) return;
                    this.sfx.set(key, clip);
                    if (key === 'ambient') this.music.clip = clip;
                }).catch(() => {});
            }
        } catch (error) {
            console.error(error);
            this.error('实验台资源或规则配置加载失败。', () => void this.boot());
        } finally {
            this.loading = false;
            this.render();
        }
    }

    update(dt: number): void {
        if (!this.kit) return;
        const g = this.session;
        if (!g || this.frozen || this.savePending || this.sheets.length || this.page.id !== 'UI07' || !g.open) return;
        if (Number.isFinite(g.secondsLeft) && g.secondsLeft > 0) {
            const second = Math.ceil(g.secondsLeft);
            g.tick(dt);
            if (!g.open) this.finishOperation();
            else if (Math.ceil(g.secondsLeft) !== second && this.lastClock !== Math.ceil(g.secondsLeft)) {
                this.lastClock = Math.ceil(g.secondsLeft);
                this.persist();
                this.render();
            }
        }
    }

    private refit(): void {
        const { top, bottom } = platform.insets();
        if (['UI01', 'UI02', 'UI18'].includes(this.screen?.root.name)) fitFrontPage(this, top, bottom);
        else this.kit.fit(top, bottom);
    }

    render(): void {
        if (!this.kit) return;
        this.kit.motion = !this.progress?.profile.settings.reducedMotion;
        this.kit.reset();
        this.screen = this.kit.mount(this.page.id);
        if (this.page.id === 'UI02' || this.page.id === 'UI18') bindNavigation(this);
        this.refit();
        if (this.page.id === 'UI07' || this.page.id === 'UI14') renderGame(this);
        else renderPage(this);
        if (['UI05', 'UI07', 'UI14', 'UI24'].includes(this.page.id)) {
            for (const sheet of this.sheets) renderSheet(this, sheet);
        }
    }

    go(id: PageId, key?: string, levelMode?: LevelMode): void {
        this.pages.push({ id, key, levelMode });
        this.render();
    }
    replace(id: PageId, key?: string, levelMode?: LevelMode): void {
        this.pages[this.pages.length - 1] = { id, key, levelMode };
        this.render();
    }
    open(id: SheetId, key?: string, action?: () => void): void {
        this.sheets.push({ id, key, action });
        this.render();
    }
    close(): void {
        this.sheets.pop();
        this.render();
    }
    home(): void {
        this.selectTab('UI02');
    }
    selectTab(id: 'UI02' | 'UI18'): void {
        if (this.page.id === id && this.pages.length === 1) return;
        const tab = id === 'UI18' ? 'book' : 'home';
        if (this.progress && this.progress.profile.selectedTab !== tab) {
            try { this.progress.update(profile => { profile.selectedTab = tab; }); }
            catch { this.notify('本次页签选择未能保存'); }
        }
        this.pages = [{ id }];
        this.sheets = [];
        this.render();
    }
    back(): void {
        const top = this.sheets[this.sheets.length - 1];
        if (['UI05', 'UI24'].includes(this.page.id) && top?.id === 'UI23') { this.close(); return; }
        // Settings and help can sit above a paused game.
        if (!['UI07', 'UI14'].includes(this.page.id) && this.page.id !== 'UI16') {
            if (this.pages.length > 1) this.pages.pop();
            this.render();
            return;
        }
        if (top) {
            if (top.id === 'UI10') { this.continueDiscovery(); return; }
            if (top.id === 'UI17') { this.leave(); return; }
            if (top.id === 'UI06') { this.markGuide('skipped'); this.close(); return; }
            if (top.id === 'UI08' || top.id === 'UI09') { this.dismissOffer(); return; }
            this.close();
        } else if (this.page.id === 'UI16') this.leave();
        else this.confirm('退出当前实验？', () => this.leave());
    }

    startLevel(levelId: string, snapshot?: Snapshot, mode: LevelMode = snapshot?.levelMode ?? this.page.levelMode ?? 'campaign'): void {
        if (!this.progress.isUnlocked(levelId, mode)) return;
        try {
            this.session = new Game(this.config, levelId, snapshot?.sessionId ?? this.sessionId(), snapshot);
            this.session.data.levelMode = mode;
            this.sheets = [];
            this.discoveryCount = 0;
            this.discovery = [];
            this.guideKey = '';
            this.restoredError = '';
            this.feedback = '';
            this.craftFeedback = null;
            this.replace('UI07', levelId);
            this.finishOperation();
            const guide = this.guideFor(levelId);
            if (!snapshot && guide && this.settings.tutorialEnabled && !this.progress.profile.tutorialFlags[guide]) {
                this.guideKey = guide;
                this.open('UI06', guide);
            }
        } catch (error) {
            console.error(error);
            this.error('无法准备此关卡，请重新加载。', () => this.startLevel(levelId, snapshot, mode));
        }
    }

    beginLevel(levelId: string): void {
        if (this.progress.profile.active) this.confirm('重新开始实验？', () => this.startLevel(levelId));
        else this.startLevel(levelId);
    }

    guideFor(levelId: string): string {
        return ({ LEVEL_001: 'triple', LEVEL_005: 'recipe', LEVEL_027: 'hidden' })[levelId] ?? '';
    }

    markGuide(result: 'done' | 'skipped'): void {
        if (!this.guideKey) return;
        const key = this.guideKey;
        try {
            this.progress.update(profile => { profile.tutorialFlags[key] = result; });
            this.guideKey = '';
        } catch { this.notify('引导记录保存失败'); }
    }

    lab(focus: string[] = []): void {
        this.session = new Game(this.config, null, this.sessionId());
        this.labCategory = '';
        this.labSearch = '';
        this.labScroll = 0;
        this.labFocus = new Set(focus);
        this.discoveryCount = 0;
        this.feedback = '';
        this.craftFeedback = null;
        this.guideKey = '';
        this.go('UI14');
    }

    restart(): void {
        const id = this.session?.level?.levelId ?? this.progress.profile.active?.levelId;
        if (id) this.startLevel(id, undefined, this.session?.data.levelMode ?? this.progress.profile.active?.levelMode);
    }

    leave(): void {
        if (this.session?.level && this.session.open) {
            try { this.progress.update(profile => { profile.active = null; }); }
            catch { this.notify('无法清除本局记录，请重试'); return; }
        }
        const level = this.session?.level;
        const list: PageId = this.session?.data.levelMode === 'dark' ? 'UI25' : 'UI04';
        if (level) this.chapter = Math.floor(this.config.levels.indexOf(level) / 12);
        this.session = null;
        this.sheets = [];
        this.discovery = [];
        this.guideKey = '';
        this.pages.pop();
        if (this.page.id === 'UI24') this.pages.pop();
        if (level && this.page.id !== list) this.pages.push({ id: list });
        this.render();
    }

    operate(action: () => boolean): void {
        if (this.frozen || this.savePending) return;
        this.resumeSound();
        if (action()) this.finishOperation();
        else this.notify('当前操作不可执行');
    }

    confirm(title: string, action: () => void): void { this.open('UI23', title, action); }

    finishOperation(): void {
        const g = this.session;
        if (!g) return;
        this.sheets = [];
        const events = [...g.events];
        g.events.length = 0;
        let recipes: string[];
        try {
            recipes = this.progress.commit(g);
            this.savePending = false;
        } catch {
            g.events.push(...events);
            this.savePending = true;
            this.error('本地记录暂未保存。请重试保存本次实验。', () => {
                this.pages.pop();
                this.finishOperation();
            });
            return;
        }
        this.discoveryCount += recipes.length;
        const craft = events.find(event => event.type === 'CraftResolved');
        this.animateItem = (craft ?? events.find(event => event.type === 'ItemCollected'))?.items?.[0]?.instanceId ?? '';
        const feedback = events.filter(event => event.message).pop();
        this.craftFeedback = craft && !recipes.length ? craft : null;
        if (craft && !recipes.length) this.notify(this.config.recipes.get(craft.recipeId).name + ' · 合成完成',
            this.settings.reducedMotion ? 1 : 2.4);
        else if (feedback) this.notify(feedback.message, 2);
        if ((this.guideKey === 'triple' && events.some(e => e.type === 'MatchResolved')) ||
            (['recipe', 'hidden'].includes(this.guideKey) && craft)) this.markGuide('done');
        if (recipes.length) {
            this.discovery.push(...recipes);
            this.play('discover');
            this.open('UI10', this.discovery[0]);
            return;
        }
        this.play(craft ? 'craft' : events.some(e => e.type === 'MatchResolved') ? 'match' : 'tap');
        if (this.settings.hapticsOn && events.length) platform.vibrate();
        this.showOutcome();
    }

    continueDiscovery(): void {
        this.discovery.shift();
        this.sheets.pop();
        if (this.discovery.length) this.open('UI10', this.discovery[0]);
        else this.showOutcome();
    }

    private showOutcome(): void {
        if (this.session.data.state === 'WIN') this.replace('UI16', this.session.level.levelId);
        else if (this.session.data.state === 'FAIL') this.open('UI17');
        else this.render();
    }

    offer(inputs: readonly string[] = []): void {
        const list = this.session.candidates();
        this.candidate = list.find(row => inputs.every(id => row.instanceIds.includes(id)))?.id ?? list[0]?.id ?? '';
        if (!list.length) { this.notify('暂无可合成配方'); return; }
        const row = this.config.recipes.get(list[0].recipeId);
        if (list.length === 1 && this.hidden(row)) this.open('UI09', list[0].id);
        else this.open('UI08');
    }

    dismissOffer(): void {
        if (this.sheets.length >= 2 && this.sheets[this.sheets.length - 2].id === 'UI08') {
            this.close();
            return;
        }
        this.session.cancelOffer();
        this.persist();
        this.close();
    }

    resumeSnapshot(s: Snapshot): void {
        if (!this.restoredError) this.startLevel(s.levelId, s);
    }

    discardActive(): void {
        try {
            this.progress.update(profile => { profile.active = null; });
            this.restoredError = '';
            this.home();
        } catch { this.notify('实验记录无法清除'); }
    }

    hidden(recipe: Recipe): boolean { return recipe.isHidden && !this.progress.discovered(recipe.recipeId); }

    levelTitle(level: Level): string {
        const targets = this.config.objectives.get(level.levelId).map(goal =>
            this.config.recipes.get(this.config.items.get(goal.targetId)?.recipeId));
        const unknown = targets.find(recipe => recipe && this.hidden(recipe));
        return unknown ? '未知' + categories[unknown.category] + '订单' : level.name;
    }

    objective(goal: Objective): string {
        const target = this.config.items.get(goal.targetId);
        const recipe = this.config.recipes.get(target?.recipeId);
        const name = recipe && this.hidden(recipe) ? '未知' + categories[recipe.category] : target?.name;
        switch (goal.type) {
        case 'STATE_GOAL': return '使食材变为' + this.config.states.get(goal.targetId).name;
        case 'CLEAR_BOARD': return '清空棋盘';
        case 'CHAIN_CRAFT': return '同一连锁制作不同料理';
        case 'CRAFT_DARK_DISH':
        case 'CRAFT_DISH': return '制作' + name;
        case 'COLLECT_ITEM': return '收集' + name;
        case 'CLEAR_ITEM': return '消除' + name;
        }
    }

    error(message: string, retry: () => void): void {
        this.errorMessage = message;
        this.retry = retry;
        if (this.page.id !== 'UI29') this.pages.push({ id: 'UI29' });
        this.render();
    }
    notify(message: string, duration = 2): void {
        this.feedback = message;
        const sequence = ++this.feedbackSequence;
        this.render();
        this.scheduleOnce(() => {
            if (sequence !== this.feedbackSequence) return;
            this.feedback = '';
            this.craftFeedback = null;
            // The notification node removes itself without rebuilding a scroll or input field.
            this.kit.root.getChildByName('Feedback')?.destroy();
            this.kit.root.getChildByName('UI27')?.destroy();
        }, duration);
    }

    resumeSound(): void {
        if (!this.frozen && this.settings.musicOn && this.music.clip && !this.music.playing) this.music.play();
        this.music.volume = this.settings.masterVolume * 0.28;
        if (!this.settings.musicOn) this.music.pause();
    }

    previewVolume(value: number): void {
        this.music.volume = value * 0.28;
    }

    play(key: string): void {
        const clip = this.sfx.get(key);
        if (!this.frozen && this.settings.sfxOn && clip) this.sound.playOneShot(clip, this.settings.masterVolume * 0.5);
    }

    changeSetting<K extends keyof Progress['profile']['settings']>(key: K, value: Progress['profile']['settings'][K]): void {
        try {
            this.progress.update(profile => {
                profile.settings[key] = value;
                if (key === 'tutorialEnabled' && value) profile.tutorialFlags = {};
            });
            this.resumeSound();
            this.render();
        } catch { this.notify('设置保存失败，请重试'); }
    }

    private persist(): void {
        if (!this.session) return;
        try { this.progress.commit(this.session); }
        catch { this.notify('本地实验记录未能保存'); }
    }
    private hide(): void {
        this.frozen = true;
        this.music.pause();
        this.persist();
        if (this.session?.open && !this.sheets.length && ['UI07', 'UI14'].includes(this.page.id)) this.open('UI15');
    }
    private show(): void {
        this.frozen = false;
        this.render();
    }
    private sessionId(): string { return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10); }
}



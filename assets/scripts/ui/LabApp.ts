import { gameMessage, installLanguage, language, languageKey, phrase, selectLanguage, type Language } from './Language';
import {
    _decorator, AudioClip, AudioSource, Component, EventKeyboard, input, Input, JsonAsset,
    KeyCode, Node, Prefab, profiler, ResolutionPolicy, resources, view,
} from 'cc';
import { Config, Level, ModeId, Objective, Recipe, TABLES, TableName } from '../domain/Config';
import { Game, GameEvent, LevelMode, Snapshot } from '../domain/Game';
import { CommitResult, Progress } from '../domain/Progress';
import { Kit, View } from './Kit';
import { fitViewport, ScreenLayout } from './ScreenLayout';
import { KitchenMotion } from './KitchenMotion';
import { MenuTransition } from './MenuTransition';
import { platform } from './Platform';
import { bindNavigation, fitFrontPage, renderPage } from './Pages';
import { renderGame, updateOrderLimits } from './GameView';
import { renderSheet } from './Sheets';
import { cultureSources } from './CultureSources';
import { openTutorial, stoveKey } from './Tutorial';
import { tutorialFlag } from './TutorialContent';
import { finishedCourse } from './GuidedStove';
import { cancelAllLongPresses } from './LongPress';

const { ccclass, property } = _decorator;
export type PageId = 'UI01' | 'UI02' | 'UI03' | 'UI04' | 'UI05' | 'UI07' | 'UI16' |
    'UI18' | 'UI19' | 'UI20' | 'UI21' | 'UI22' | 'UI24' | 'UI25' | 'UI28' | 'UI29';
export type SheetId = 'UI08' | 'UI09' | 'UI10' | 'UI11' | 'UI13' | 'UI15' | 'UI17' | 'UI23' | 'UI26' | 'UI30';
export interface Route {
    id: PageId; key?: string; mode?: ModeId; cookbookDishId?: string;
    result?: { game: Game; victory: CommitResult; discoveryCount: number };
}
export interface Overlay { id: SheetId; key?: string; action?: () => void; }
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
    localChapter = 0;
    darkTab = 0;
    darkScroll = 0;
    bookDarkTab = 0;
    bookCategory = '';
    bookTier = '';
    bookCuisine = '';
    bookRare = false;
    bookFiltersOpen = false;
    bookSearch = '';
    bookScroll = 0;
    candidate = '';
    pair = '';
    toolTarget = '';
    toolRevision = 0;
    private feedbackSequence = 0;
    hintActive = false;
    feedback = '';
    craftFeedback: GameEvent | null = null;
    animateItem = '';
    discovery: string[] = [];
    discoveryCount = 0;
    victory: CommitResult | null = null;
    private replacingSession: string;
    confirmRecovery = false;
    private releaseProfileLock?: () => void;

    private async acquireProfileLock(): Promise<boolean> {
        if (this.releaseProfileLock || typeof navigator === 'undefined' || !navigator.locks) return true;
        return new Promise((resolve, reject) => {
            void navigator.locks.request('crazy-cooking-profile', { ifAvailable: true }, async lock => {
                if (!lock || !this.isValid) { resolve(false); return; }
                await new Promise<void>(release => {
                    this.releaseProfileLock = release;
                    resolve(true);
                });
            }).catch(reject);
        });
    }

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
    private readonly kitchenMotion = new KitchenMotion();
    private readonly transition = new MenuTransition();
    private sfx = new Map<string, AudioClip>();

    get page(): Route { return this.pages[this.pages.length - 1]; }
    get levelOpenedFromBook(): boolean {
        return ['UI18', 'UI19', 'UI20'].includes(this.pages[this.pages.length - 2]?.id);
    }
    get settings() { return this.progress.profile.settings; }
    get canVibrate(): boolean { return platform.canVibrate; }

    onLoad(): void {
        view.setDesignResolutionSize(750, 1624, ResolutionPolicy.SHOW_ALL);
        profiler.hideStats();
        let saved: string | null = null;
        try { saved = platform.storage.getItem(languageKey); }
        catch { /* 存储不可用时，启动页仍可按设备语言显示。 */ }
        selectLanguage(saved, platform.deviceLanguage);
        this.uiRoot ??= this.node.getChildByName('UIRoot');
        this.kit = new Kit(this.uiRoot, [this.loadingScreen, this.errorScreen]);
        view.on('canvas-resize', this.resize, this);
        this.hideListener = platform.lifecycle(() => this.hide(), () => this.show());
        platform.initSharing();
        input.on(Input.EventType.KEY_DOWN, this.onKey, this);
        this.music = this.node.addComponent(AudioSource);
        this.music.loop = true;
        this.sound = this.node.addComponent(AudioSource);
        this.render();
        void this.boot();
    }

    onDestroy(): void {
        view.off('canvas-resize', this.resize, this);
        input.off(Input.EventType.KEY_DOWN, this.onKey, this);
        this.releaseProfileLock?.();
        this.hideListener?.();
        this.transition.finish();
        this.kitchenMotion.dispose();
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
            this.confirmRecovery = false;
            if (!await this.acquireProfileLock()) {
                this.error('另一个窗口正在使用此档案。关闭那个窗口后重试。', () => void this.boot());
                return;
            }
            const tables = await Promise.all(TABLES.map(async name => {
                const asset = await load('config/' + name, JsonAsset).catch(error => {
                    throw new Error('读取配置表 ' + name + ' 失败 · ' + error.message);
                });
                this.loadedCount++;
                if (this.page.id === 'UI01') renderPage(this);
                return [name, asset.json];
            }));
            const data = Object.fromEntries(tables);
            this.config = new Config(data as Record<TableName, unknown[]>);
            installLanguage(data.Localization);
            for (const card of this.config.menu.values())
                for (const id of card.sourceIds)
                    if (!cultureSources.has(id)) throw new Error('MenuCard ' + card.dishId + ' 引用了未登记的来源 ' + id);
            this.kit.setArt(this.config.arts);
            await this.kit.load();
            this.loadedCount++;
            this.progress = new Progress(platform.storage, this.config);
            if (this.progress.readError) {
                this.error('无法读取本地档案。旧记录仍保留，请重试读取。', () => void this.boot());
                return;
            }
            this.pages = [{ id: this.progress.profile.selectedTab === 'book' ? 'UI18' : 'UI02' }];
            this.restoredError = '';
            if (this.progress.profile.active) {
                const s = this.progress.profile.active;
                try { this.progress.restore(s); }
                catch { this.restoredError = '本次实验记录和当前版本不兼容。'; }
                this.pages.push({ id: 'UI24' });
            } else if (this.progress.profile.legacyActive) {
                this.restoredError = '旧版食单已更换。可以放弃旧局并返回首页。';
                this.pages.push({ id: 'UI24' });
            }
            let showUpgradeTutorial: boolean;
            try { showUpgradeTutorial = this.progress.registerTutorialBuild(platform.tutorialBuildId, tutorialFlag); }
            catch {
                this.error('未能保存本次版本记录，请重试。', () => void this.boot());
                return;
            }
            if (showUpgradeTutorial) {
                this.guideKey = tutorialFlag;
                openTutorial(this);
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
        if (!this.frozen) {
            this.kitchenMotion.tick(dt);
            this.transition.tick(dt);
        }
        const g = this.session;
        if (!g || this.frozen || this.savePending || this.sheets.length || this.page.id !== 'UI07' || !g.open) return;
        if (Number.isFinite(g.secondsLeft) && g.secondsLeft > 0) {
            const second = Math.ceil(g.secondsLeft);
            g.tick(dt);
            if (!g.open) this.finishOperation();
            else if (Math.ceil(g.secondsLeft) !== second && this.lastClock !== Math.ceil(g.secondsLeft)) {
                this.lastClock = Math.ceil(g.secondsLeft);
                // Keep the touch target alive when a countdown tick falls inside a press or a stroke.
                try { this.progress.commit(g); }
                catch { this.handleSaveFailure(); return; }
                updateOrderLimits(this);
            }
        }
    }

    private resize(): void {
        this.transition.finish();
        if (this.screen && ['UI01', 'UI02', 'UI18'].includes(this.screen.root.name)) {
            fitViewport(this.uiRoot);
            const { top, bottom } = platform.insets();
            fitFrontPage(this, top, bottom);
            return;
        }
        this.render();
    }

    render(): void {
        if (!this.kit) return;
        this.kit.motion = !this.progress?.profile.settings.reducedMotion;
        const overlays = ['UI05', 'UI07', 'UI24'].includes(this.page.id) ? this.sheets : [];
        const sheet = overlays[overlays.length - 1];
        this.transition.prepare(this.kit, this.screen?.root, this.page, this.pages.length, sheet, overlays.length,
            this.kit.motion && !this.frozen);
        this.kit.reset();
        this.screen = this.kit.mount(this.page.id);
        if (this.page.id === 'UI02' || this.page.id === 'UI18') bindNavigation(this);
        const height = fitViewport(this.uiRoot);
        const insets = platform.insets();
        const front = ['UI01', 'UI02', 'UI18'].includes(this.page.id);
        const layout = new ScreenLayout(height, insets.top, insets.bottom, this.page.id);
        if (front) fitFrontPage(this, insets.top, insets.bottom);
        else layout.prepare(this.screen.root);
        if (this.page.id === 'UI07') renderGame(this);
        else renderPage(this);
        if (!front) layout.place(this.screen.root);
        for (const overlay of overlays) {
            renderSheet(this, overlay);
            const layer = this.kit.root.children[this.kit.root.children.length - 1];
            new ScreenLayout(height, insets.top, insets.bottom, overlay.id).place(layer);
        }
        if (this.progress?.profile.settings.highContrast) this.kit.contrast();
        const top = this.kit.root.children[this.kit.root.children.length - 1];
        const onSheet = sheet && top?.name === sheet.id;
        this.kitchenMotion.present(this, onSheet ? top : this.screen.root, onSheet ? sheet.id : this.page.id);
        this.transition.bind(onSheet ? top : this.screen.root);
    }

    private route(id: PageId, key?: string, mode?: ModeId | LevelMode): Route {
        if (id === 'UI05' || id === 'UI07' || id === 'UI16') {
            const level = this.config.levelIndex.get(key);
            return { id, key, mode: level?.mode };
        }
        return { id, key, mode: mode === 'campaign' ? 'MAIN' : mode === 'dark' ? 'DARK' : mode };
    }

    go(id: PageId, key?: string, mode?: ModeId | LevelMode): void {
        if (this.savePending || (id === 'UI05' && !this.progress.isUnlocked(key, mode))) return;
        this.pages.push(this.route(id, key, mode));
        this.render();
    }
    replace(id: PageId, key?: string, mode?: ModeId | LevelMode): void {
        this.pages[this.pages.length - 1] = this.route(id, key, mode);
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
        if (id === 'UI18') this.bookScroll = 0;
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
        if (this.page.id === 'UI29') return;
        if (this.page.id === 'UI22' && this.page.key === stoveKey && this.guideKey === tutorialFlag) {
            this.markGuide(finishedCourse(this.page) ? 'done' : 'skipped');
        }
        const top = this.sheets[this.sheets.length - 1];
        if (['UI05', 'UI24'].includes(this.page.id) && top?.id === 'UI23') { this.close(); return; }
        // Settings and help can sit above a paused game.
        if (this.page.id !== 'UI07' && this.page.id !== 'UI16') {
            if (this.pages.length > 1) this.pages.pop();
            this.render();
            return;
        }
        if (top) {
            if (top.id === 'UI10') { this.continueDiscovery(); return; }
            if (top.id === 'UI17') { this.leave(); return; }
            if (top.id === 'UI08' || top.id === 'UI09') { this.dismissOffer(); return; }
            this.close();
        } else if (this.page.id === 'UI16') this.leave();
        else this.confirm('退出当前实验？', () => this.leave());
    }

    startLevel(levelId: string, snapshot?: Snapshot, mode?: ModeId | LevelMode, replaceActive = false,
        cookbookDishId?: string): void {
        if (this.savePending) return;
        if (!this.progress.isUnlocked(levelId, mode)) return;
        const active = this.progress.profile.active;
        if (active && active.sessionId !== snapshot?.sessionId && !replaceActive) {
            this.confirm(active.levelId === levelId ? '重新开始实验？' : '开始新挑战并替换未完成的食单？',
                () => this.startLevel(levelId, snapshot, mode, true, cookbookDishId));
            return;
        }
        try {
            this.session = snapshot ? this.progress.restore(snapshot) :
                this.progress.newGame(levelId, this.sessionId(), undefined, cookbookDishId);
            this.replacingSession = replaceActive ? active?.sessionId : undefined;
            this.sheets = [];
            this.discoveryCount = this.session.data.newDishIds?.length ?? 0;
            this.discovery = [];
            this.hintActive = false;
            this.victory = null;
            this.guideKey = '';
            this.restoredError = '';
            this.feedback = '';
            this.craftFeedback = null;
            this.replace('UI07', levelId);
            this.finishOperation();
            if (!snapshot && levelId === 'LEVEL_001' && !this.savePending && this.settings.tutorialEnabled &&
                !this.progress.profile.tutorialFlags[tutorialFlag]) {
                this.guideKey = tutorialFlag;
                openTutorial(this);
            }
        } catch (error) {
            console.error(error);
            this.error('无法准备此关卡，请重新加载。', () => {
                this.pages.pop();
                this.startLevel(levelId, snapshot, mode, replaceActive, cookbookDishId);
            });
        }
    }

    beginLevel(levelId: string): void {
        this.startLevel(levelId, undefined, this.page.mode, false, this.page.cookbookDishId);
    }

    markGuide(result: 'done' | 'skipped'): void {
        if (!this.guideKey) return;
        const key = this.guideKey;
        try {
            this.progress.update(profile => { profile.tutorialFlags[key] = result; });
            this.guideKey = '';
        } catch { this.notify('引导记录保存失败'); }
    }

    challengeFromBook(dishId: string): void {
        const level = this.config.challengeByDish.get(dishId);
        if (!level || this.savePending || !this.progress.isUnlocked(level.levelId, level.mode)) return;
        const route = this.route('UI05', level.levelId);
        if (this.config.cookbookChallenges.get(level.levelId)?.dishIds.includes(dishId)) route.cookbookDishId = dishId;
        this.pages.push(route);
        this.beginLevel(level.levelId);
    }

    restart(): void {
        const game = this.page.result?.game ?? this.session;
        const id = game?.level?.levelId ?? this.progress.profile.active?.levelId;
        if (id) this.startLevel(id, undefined, game?.data.mode ?? this.progress.profile.active?.mode, true,
            game?.data.cookbookDishId ?? this.progress.profile.active?.cookbookDishId);
    }

    openRouteFromResult(routeId: string): void {
        const route = this.config.routes.get(routeId);
        if (!route) return;
        this.localChapter = this.config.orderedCuisines.findIndex(cuisine => cuisine.id === route.cuisineId);
        this.session = null;
        this.sheets = [];
        this.pages = [{ id: 'UI02' }, { id: 'UI04', mode: 'LOCAL' }, { id: 'UI04', mode: 'LOCAL', key: routeId }];
        this.render();
    }

    leave(): void {
        if (this.session?.level && this.progress.profile.active?.sessionId === this.session.data.sessionId) {
            try { this.progress.update(profile => { profile.active = null; }); }
            catch { this.notify('无法清除本局记录，请重试'); return; }
        }
        const level = (this.page.result?.game ?? this.session)?.level;
        const fromBook = this.levelOpenedFromBook;
        const list: PageId = level?.mode === 'DARK' ? 'UI25' : 'UI04';
        if (level?.mode === 'MAIN') this.chapter = level.cuisineId ?
            this.config.orderedCuisines.findIndex(row => row.id === level.cuisineId) : this.config.cuisines.size;
        this.session = null;
        this.sheets = [];
        this.discovery = [];
        this.guideKey = '';
        if (this.pages.length > 1) this.pages.pop();
        if (this.page.id === 'UI24' && this.pages.length > 1) this.pages.pop();
        if (!fromBook && level && (this.page.id !== list || (level.mode === 'LOCAL' && this.page.key !== level.routeId))) {
            if (level.mode === 'LOCAL' && this.page.id !== 'UI04') this.pages.push({ id: 'UI04', mode: 'LOCAL' });
            this.pages.push({ id: list, key: level.routeId ?? undefined, mode: level.mode });
        }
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
        if (events.length || this.replacingSession || !g.data.turns)
            this.hintActive = events.some(e => e.type === 'ToolUsed' && e.effectId &&
                this.config.effects.get(e.effectId)?.effectType === 'HINT');
        let result: CommitResult;
        try {
            result = this.progress.commit(g, this.replacingSession);
            this.savePending = false;
            this.replacingSession = undefined;
            g.events.length = 0;
        } catch {
            this.handleSaveFailure();
            return;
        }
        const recipes = result.discoveries.map(id => this.config.recipesByDish.get(id).recipeId);
        if (g.data.state === 'WIN') this.victory = result;
        this.discoveryCount += recipes.length;
        const craft = events.find(event => event.type === 'CraftResolved');
        this.animateItem = (craft ?? events.find(event => event.type === 'ItemCollected'))?.items?.[0]?.instanceId ?? '';
        const feedback = events.filter(event => event.message).pop();
        this.craftFeedback = craft && !recipes.length ? craft : null;
        if (craft && !recipes.length) this.notify(this.config.recipes.get(craft.recipeId).name + ' · 合成完成',
            this.settings.reducedMotion ? 1 : 2.4);
        else if (feedback) this.notify(gameMessage(feedback.message), 2);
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
        if (this.session.data.state === 'WIN') {
            this.feedback = '';
            this.craftFeedback = null;
            const route = this.route('UI16', this.session.level.levelId);
            route.result = { game: this.session, victory: this.victory, discoveryCount: this.discoveryCount };
            this.pages[this.pages.length - 1] = route;
            this.render();
        }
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
        this.finishOperation();
    }

    resumeSnapshot(s: Snapshot): void {
        if (s && !this.restoredError) this.startLevel(s.levelId, s, s.mode);
    }

    discardActive(): void {
        try {
            this.progress.update(profile => { profile.active = null; profile.legacyActive = false; });
            this.restoredError = '';
            this.back();
        } catch { this.notify('实验记录无法清除'); }
    }

    hidden(recipe: Recipe): boolean {
        return (recipe.isHidden || this.config.journalsByDish.has(recipe.outputDishId)) &&
            !this.progress.discovered(recipe.recipeId);
    }

    unknownArt(dishId: string): string {
        return this.config.artKey(this.config.journalsByDish.get(dishId)?.unknownArtId, 'unknown');
    }

    reveal(journalId: string, layer: 1 | 2): void {
        try {
            this.progress.reveal(journalId, layer);
            this.render();
        } catch {
            this.error('线索暂未保存。请重试。', () => {
                this.pages.pop();
                this.reveal(journalId, layer);
            });
        }
    }

    levelTitle(level: Level): string {
        return level.name;
    }

    objective(goal: Objective): string {
        const target = this.config.items.get(goal.targetId);
        const name = target?.name;
        switch (goal.type) {
        case 'STATE_GOAL': return phrase('使食材变为{0}', this.config.states.get(goal.targetId).name);
        case 'CLEAR_BOARD': return '清空棋盘';
        case 'CHAIN_CRAFT': return '同一连锁制作不同料理';
        case 'CRAFT_DARK_DISH':
        case 'CRAFT_DISH': return phrase('制作{0}', name);
        case 'COLLECT_ITEM': return phrase('收集{0}', name);
        case 'CLEAR_ITEM': return phrase('消除{0}', name);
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
            this.screen.root.getChildByName('UI27')?.destroy();
            if (this.page.id === 'UI07') this.screen.show('BoardHint', true);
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

    changeLanguage(next: Language): void {
        try { platform.storage.setItem(languageKey, next); }
        catch { this.notify('设置保存失败，请重试'); return; }
        if (language === next) return;
        selectLanguage(next);
        this.render();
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
        if (!this.session?.open || this.savePending) return;
        this.finishOperation();
    }
    private handleSaveFailure(): void {
        this.savePending = true;
        this.error('本地记录暂未保存。请重试保存本次实验。', () => {
            this.pages.pop();
            this.finishOperation();
        });
    }
    private hide(): void {
        cancelAllLongPresses();
        this.frozen = true;
        this.transition.finish();
        this.music.pause();
        if (!this.sheets.length && this.page.id === 'UI07') {
            this.persist();
            if (this.session?.open && !this.savePending) this.open('UI15');
        }
    }
    private show(): void {
        this.frozen = false;
        this.render();
    }
    private sessionId(): string { return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10); }
}

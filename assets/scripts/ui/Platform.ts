import { t } from './Language';
import { game, Game as EngineGame, settings, sys, view } from 'cc';

type MiniGame = {
    env?: { USER_DATA_PATH: string };
    getFileSystemManager?: () => { copyFileSync: (source: string, destination: string) => void };
    showShareMenu?: (options: { menus?: string[]; fail?: () => void }) => void;
    onShareAppMessage?: (listener: typeof shareCard) => void;
    onShareTimeline?: (listener: typeof shareCard) => void;
    getAccountInfoSync?: () => { miniProgram?: { envVersion?: string; version?: string } };
    getAppBaseInfo?: () => { language?: string };
    getSystemInfoSync?: () => { language?: string };
    getWindowInfo?: () => { screenWidth: number; screenHeight: number; safeArea?: { top: number; bottom: number } };
    getMenuButtonBoundingClientRect?: () => { bottom: number };
    getStorageInfoSync?: () => { keys: string[] };
    onHide?: (callback: () => void) => void;
    onShow?: (callback: () => void) => void;
    offHide?: (callback: () => void) => void;
    offShow?: (callback: () => void) => void;
    vibrateShort?: (options: { type: 'light'; fail: () => void }) => void;
    showKeyboard?: (data: { defaultValue: string; maxLength: number; multiple: boolean; confirmType: string }) => void;
    hideKeyboard?: () => void;
    onKeyboardConfirm?: (callback: (data: { value: string }) => void) => void;
    offKeyboardConfirm?: (callback: (data: { value: string }) => void) => void;
};
const wx = (globalThis as unknown as { wx?: MiniGame }).wx;
let shareMenuInitialized = false;
let localShareCover: string;

function shareCard(): { title: string; imageUrl: string } {
    const cover = 'share-table.jpg';
    // The native share preview can read a wx user file even when it cannot resolve a package URL.
    if (!localShareCover && wx?.env?.USER_DATA_PATH && wx.getFileSystemManager) {
        const destination = wx.env.USER_DATA_PATH + '/' + cover;
        try {
            wx.getFileSystemManager().copyFileSync(cover, destination);
            localShareCover = destination;
        } catch { /* Use the package path if the host has no writable storage. */ }
    }
    return { title: t('翻翻就开席｜来翻食材牌，一起做桌好菜！'), imageUrl: localShareCover || cover };
}

export const platform = {
    get deviceLanguage(): string {
        try {
            const host = wx?.getAppBaseInfo?.().language || wx?.getSystemInfoSync?.().language;
            if (host) return host;
        } catch { /* 使用引擎提供的语言代码。 */ }
        return sys.languageCode || sys.language;
    },
    initSharing(): void {
        if (!wx || shareMenuInitialized) return;
        // These are game-wide handlers. They do not depend on a scene or a player profile.
        shareMenuInitialized = true;
        try {
            wx.onShareAppMessage?.(shareCard);
            const menus = ['shareAppMessage'];
            if (wx.onShareTimeline) {
                wx.onShareTimeline(shareCard);
                menus.push('shareTimeline');
            }
            wx.showShareMenu?.({ menus, fail: () => wx.showShareMenu?.({}) });
        } catch (error) {
            console.warn('微信分享菜单初始化失败', error);
        }
    },
    get tutorialBuildId(): string {
        const build = settings.querySettings<string>('cookingLab', 'buildId') || 'editor-preview';
        if (!wx) return JSON.stringify([sys.platform, build]);
        let account: ReturnType<NonNullable<MiniGame['getAccountInfoSync']>>['miniProgram'];
        try { account = wx.getAccountInfoSync?.()?.miniProgram; }
        catch { /* Older hosts still have the ID embedded in the package. */ }
        return JSON.stringify(['wechat', account?.envVersion || 'unknown', account?.version || '', build]);
    },
    storage: {
        getItem(key: string): string | null {
            const value = sys.localStorage.getItem(key);
            // Creator's WeChat adapter passes through the empty string returned for absent keys.
            if (value === '' && wx && !wx.getStorageInfoSync?.().keys.includes(key)) return null;
            return value ?? null;
        },
        setItem(key: string, value: string): void { sys.localStorage.setItem(key, value); },
    },
    get canOpenSource(): boolean { return !wx && sys.isBrowser; },
    openSource(uri: string): void {
        if (this.canOpenSource && /^https?:\/\//.test(uri)) sys.openURL(uri);
    },
    get canVibrate(): boolean { return !!wx?.vibrateShort || (typeof navigator !== 'undefined' && !!navigator.vibrate); },
    vibrate(): void {
        if (wx?.vibrateShort) wx.vibrateShort({ type: 'light', fail: () => {} });
        else if (typeof navigator !== 'undefined') navigator.vibrate?.(16);
    },
    insets(): { top: number; bottom: number } {
        const screen = wx?.getWindowInfo?.();
        if (screen?.screenWidth) {
            const scale = 375 / screen.screenWidth;
            return { top: Math.max(16, Math.ceil(Math.max(screen.safeArea?.top ?? 0,
                wx.getMenuButtonBoundingClientRect?.().bottom ?? 0) * scale + 5)),
                bottom: Math.max(8, Math.ceil((screen.screenHeight - (screen.safeArea?.bottom ?? screen.screenHeight)) * scale)) };
        }
        const visible = view.getVisibleSize(), safe = sys.getSafeAreaRect();
        return { top: Math.max(14, (visible.height - safe.y - safe.height) / 2 + 7),
            bottom: Math.max(8, safe.y / 2) };
    },
    lifecycle(onHide: () => void, onShow: () => void): () => void {
        if (wx?.onHide && wx?.onShow) {
            wx.onHide(onHide);
            wx.onShow(onShow);
            return () => { wx.offHide?.(onHide); wx.offShow?.(onShow); };
        }
        game.on(EngineGame.EVENT_HIDE, onHide);
        game.on(EngineGame.EVENT_SHOW, onShow);
        return () => { game.off(EngineGame.EVENT_HIDE, onHide); game.off(EngineGame.EVENT_SHOW, onShow); };
    },
};


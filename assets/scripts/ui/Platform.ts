import { game, Game as EngineGame, settings, sys, view } from 'cc';

type MiniGame = {
    getAccountInfoSync?: () => { miniProgram?: { envVersion?: string; version?: string } };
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

export const platform = {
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


import { bootLanguage } from './BootLanguage';

export const languages = ['en', 'zh-Hans', 'zh-Hant'] as const;
export type Language = typeof languages[number];
export const languageKey = 'crazy-cooking.language';
export let language: Language = 'zh-Hans';

export function selectLanguage(saved: string | null, device = ''): void {
    const choice = languages.find(id => id === saved);
    const code = device.replace(/_/g, '-').toLowerCase();
    language = choice ? choice :
        /^(zh|cmn)(-|$)/.test(code) ?
            !code.includes('-hans') && /-(hant|tw|hk|mo)(-|$)/.test(code) ? 'zh-Hant' : 'zh-Hans' :
            code ? 'en' : 'zh-Hans';
}

// 所有语言共用 Luban 的 source 键。存档、教学定位和关卡判断始终使用原值。
interface Translation {
    source: string;
    zhHans: string;
    zhHant: string;
    en: string;
}
const entries = new Map<string, Translation>();
export function installLanguage(rows: readonly Translation[]): void {
    for (const row of rows) entries.set(row.source, row);
}
installLanguage(bootLanguage);

function lookup(key: string, locale = language): string | undefined {
    const row = entries.get(key);
    return locale === 'en' ? row?.en : locale === 'zh-Hant' ? row?.zhHant : row?.zhHans;
}

export function languageName(locale: Language): string {
    return lookup('简体中文', locale) ?? locale;
}

export function matchesDish(name: string, query: string): boolean {
    const row = entries.get(name);
    if (name.includes(query) || row?.zhHans.includes(query) || row?.zhHant.includes(query)) return true;
    const normalize = (s: string) => s.toLowerCase().replace(/[’'\s-]+/g, '');
    const term = normalize(query);
    return !!term && normalize(row?.en ?? '').includes(term);
}

export function t(value: string): string {
    if (!value) return value;
    const exact = lookup(value);
    if (exact) return exact;
    if (!/[\u3400-\u9fff、＋]/.test(value)) return value;
    // 先匹配整句，再拆解列表，避免误拆菜名和说明中的标点。
    for (const separator of ['\n', '　·　', ' · ', '  /  ', ' ＋ ', '、', ' ×', '  ›']) {
        if (value.includes(separator)) {
            const join = language !== 'en' ? separator : separator === '、' ? ', ' : separator === ' ＋ ' ? ' + ' : separator;
            return value.split(separator).map(t).join(join);
        }
    }
    return value;
}

export function phrase(key: string, ...args: (string | number)[]): string {
    const pattern = lookup(key) ?? key;
    return pattern.replace(/\{(\d+)\}/g, (_, i) => t(String(args[Number(i)])));
}

// 兼容旧存档的失败原因和领域层生成的动态反馈。
const messages: [RegExp, string][] = [
    [/^还需完成 (\d+) 组三同。做糖霜蒜山前，先留一瓣蒜。$/, '还需完成 {0} 组三同。做糖霜蒜山前，先留一瓣蒜。'],
    [/^还需完成 (\d+) 组三同。$/, '还需完成 {0} 组三同。'],
    [/^可以试试收集(.+)$/, '可以试试收集{0}'],
    [/^(.+)已生效$/, '{0}已生效'],
    [/^已解锁 (\d+) 件食材$/, '已解锁 {0} 件食材'],
    [/^(.+) · 节省 (\d+) 步$/, '{0} · 节省 {1} 步'],
];
export function gameMessage(message: string): string {
    for (const [pattern, key] of messages) {
        const match = pattern.exec(message);
        if (match) return phrase(key, ...match.slice(1));
    }
    return t(message);
}

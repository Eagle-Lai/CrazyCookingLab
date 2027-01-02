import { t } from './Language';
import {
    AssetManager,
    assetManager,
    Button,
    Color,
    EditBox,
    EventTouch,
    instantiate,
    isValid,
    Label,
    Node,
    NodePool,
    Prefab,
    resources,
    ScrollView,
    Sprite,
    SpriteFrame,
    Tween,
    tween,
    UITransform,
    Vec2,
    Vec3,
} from 'cc';
import type { Art } from '../domain/Config';
import { FoodPhotography } from './FoodPhotography';
import { cancelAllLongPresses, cancelLongPress, startLongPress } from './LongPress';

export const palette = {
    paper: '#FFF0D9',
    porcelain: '#FFF8EB',
    text: '#482419',
    muted: '#754B36',
    vermilion: '#C64028',
    honey: '#F8D99E',
    tan: '#F4DEBD',
    lotus: '#FBE2CC',
    gold: '#EAC181',
    cinnabar: '#C23B22',
};
const color = (value: string) => new Color().fromHEX(value);

// 教程通过原始行标题定位操作目标，显示语言不参与判断。
const rowTitles = new WeakMap<Node, string>();
export function sourceTitle(node: Node): string {
    return rowTitles.get(node) ?? '';
}

export class View {
    constructor(
        readonly kit: Kit,
        readonly root: Node,
    ) {}
    at(path: string): Node {
        const node = path ? this.root.getChildByPath(path) : this.root;
        if (!node) throw Error(this.root.name + ' 缺少 Prefab 节点 ' + path);
        return node;
    }
    show(path: string, visible: boolean): void {
        this.at(path).active = visible;
    }
    text(path: string, value: string): void {
        const node = this.at(path);
        if (path === 'Name' || path === 'Title' || path === 'Index') rowTitles.set(node, value);
        node.getComponent(Label).string = t(value);
    }
    tint(path: string, value: string): void {
        this.at(path).getComponent(Sprite).color = color(value);
    }
    bar(path: string, fraction: number): void {
        this.at(path + '/Fill').setScale(Math.max(0, Math.min(1, fraction)), 1, 1);
    }
    image(path: string, key: string, fallback = 'plate', applied?: () => void): void {
        const target = this.at(path).getComponent(Sprite);
        this.applyFrame(target, this.kit.frame(key), key === fallback ? '' : fallback, applied);
    }
    private applyFrame(target: Sprite, source: Promise<SpriteFrame | null>, fallback: string, applied?: () => void): void {
        const old = this.kit.imageRequests.get(target) ?? 0;
        this.kit.imageRequests.set(target, old + 1);
        void source.then(async (frame) => {
            if (!frame && fallback) frame = await this.kit.frame(fallback);
            if (frame && isValid(target, true) && this.kit.imageRequests.get(target) === old + 1) {
                target.spriteFrame = frame;
                applied?.();
            }
        });
    }
    food(path: string, key: string, fallback = 'plate'): void {
        const node = this.at(path), box = node.getComponent(UITransform), target = node.getComponent(Sprite);
        target.sizeMode = Sprite.SizeMode.CUSTOM;
        target.spriteFrame = null;
        const scale = node.worldScale;
        const aspect = (box.width * Math.abs(scale.x)) / (box.height * Math.abs(scale.y));
        const source = this.kit.photography.frame(this.kit, key, aspect)
            .then(photo => photo ?? this.kit.frame(key));
        this.applyFrame(target, source, fallback);
    }
    containedImage(path: string, key: string, fallback: string): void {
        const node = this.at(path), box = node.getComponent(UITransform);
        const { width, height } = box, origin = node.position.clone();
        this.image(path, key, fallback, () => {
            const sprite = node.getComponent(Sprite);
            sprite.trim = true;
            const rect = sprite.spriteFrame.rect, scale = Math.min(width / rect.width, height / rect.height);
            box.setContentSize(rect.width * scale, rect.height * scale);
            node.setPosition(origin.x + (width - box.width) / 2, origin.y - (height - box.height) / 2);
        });
    }
    button(path: string, action?: () => void, caption?: string, tone?: string): void {
        const node = this.at(path),
            label = node.getChildByName('Caption').getComponent(Label);
        if (caption !== undefined) label.string = t(caption);
        if (!action) {
            node.getComponent(Sprite).color = color(palette.tan);
            label.color = color(palette.muted);
        } else if (tone) {
            node.getComponent(Sprite).color = color(tone);
            label.color = color(tone === palette.cinnabar || tone === palette.vermilion ? palette.porcelain : palette.text);
        }
        node.getComponent(Button).interactable = !!action;
        if (action) node.on(Button.EventType.CLICK, action);
    }
    search(value: string, apply: (query: string) => void): void {
        const node = this.at('Search'),
            input = node.getComponent(EditBox);
        input.placeholder = t(input.placeholder);
        input.string = value;
        node.on('editing-did-ended', () => {
            if (node.isChildOf(this.kit.root) && value !== input.string.trim()) apply(input.string.trim());
        });
    }
    list(path: string, length: number, horizontal = false): ScrollView {
        const scroll = this.at(path).getComponent(ScrollView);
        const viewport = scroll.node.getComponent(UITransform);
        scroll.content
            .getComponent(UITransform)
            .setContentSize(
                horizontal ? Math.max(viewport.width, length) : viewport.width,
                horizontal ? viewport.height : Math.max(viewport.height, length),
            );
        return scroll;
    }
    virtual(
        path: string,
        count: number,
        columns: number,
        pitch: number,
        offset: number,
        render: (i: number, content: Node) => Node,
        moved: (offset: number) => void,
    ): void {
        const height = Math.ceil(count / columns) * pitch,
            scroll = this.list(path, height);
        const shown = new Map<number, Node>();
        const viewport = scroll.node.getComponent(UITransform);
        const refresh = (at: number) => {
            const first = Math.max(0, (Math.floor(at / pitch) - 1) * columns);
            const last = Math.min(count, (Math.ceil((at + viewport.height) / pitch) + 1) * columns);
            for (const [i, node] of shown)
                if (i < first || i >= last) {
                    this.kit.release(node);
                    shown.delete(i);
                }
            for (let i = first; i < last; i++) if (!shown.has(i)) shown.set(i, render(i, scroll.content));
        };
        const initial = Math.max(0, Math.min(offset, height - viewport.height));
        scroll.scrollToOffset(new Vec2(0, initial), 0);
        scroll.node.on('scrolling', () => {
            const at = scroll.getScrollOffset().y;
            moved(at);
            refresh(at);
        });
        scroll.node.on(Node.EventType.SIZE_CHANGED, () => {
            this.list(path, height);
            const at = Math.max(0, Math.min(scroll.getScrollOffset().y, height - viewport.height));
            scroll.scrollToOffset(new Vec2(0, at), 0);
            moved(at);
            refresh(at);
        });
        refresh(initial);
    }
}

export class Kit {
    readonly root: Node;
    readonly photography = new FoodPhotography();
    readonly imageRequests = new WeakMap<Sprite, number>();
    motion = true;
    private readonly prefabs = new Map<string, Prefab>();
    private readonly itemPool = new NodePool();
    private readonly pooled = new Set<Node>();
    private readonly bundles = new Map<string, Promise<AssetManager.Bundle>>();
    private readonly sprites = new Map<string, Promise<SpriteFrame | null>>();
    private readonly art = new Map<string, Art>();
    private readonly failed = new Set<string>();
    constructor(root: Node, initial: Prefab[]) {
        this.root = root;
        initial.forEach((p) => this.prefabs.set(p.name, p));
    }
    async load(): Promise<void> {
        const all = await new Promise<Prefab[]>((resolve, reject) =>
            resources.loadDir('prefabs', Prefab, (error, list) => (error ? reject(error) : resolve(list))),
        );
        all.forEach((asset) => this.prefabs.set(asset.name, asset));
        const screens = Array.from({ length: 30 }, (_, i) => 'UI' + String(i + 1).padStart(2, '0'))
            .filter(name => name !== 'UI14');
        const items = ['FoodTile', 'ChapterTab', 'DarkLevelCard', 'FactRow', 'FilterTab', 'GoalLine', 'HelpRow',
            'LevelCard', 'Navigation', 'OfferRow', 'OrderRow', 'PairChoice', 'RecipeCard', 'SlotRow', 'ToolRow', 'TraySlot'];
        for (const name of [...screens, ...items])
            if (!this.prefabs.has(name)) throw new Error('缺少必需的 Prefab ' + name);
    }
    mount(name: string, parent = this.root, x?: number, y?: number): View {
        const asset = this.prefabs.get(name);
        if (!asset) throw Error('缺少 Prefab ' + name);
        const tile = name === 'FoodTile';
        const node = (tile && this.itemPool.get()) || instantiate(asset);
        if (tile) this.pooled.add(node);
        if (!tile) {
            for (const label of node.getComponentsInChildren(Label)) {
                if (label.overflow === Label.Overflow.CLAMP) label.overflow = Label.Overflow.SHRINK;
                if (label.string) label.string = t(label.string);
            }
        }
        node.setParent(parent);
        if (x !== undefined) node.setPosition(x, -(y ?? 0));
        return new View(this, node);
    }
    release(node: Node): void {
        cancelLongPress(node);
        if (this.pooled.delete(node)) {
            Tween.stopAllByTarget(node);
            const artwork = node.getChildByName('Artwork').getComponent(Sprite);
            artwork.spriteFrame = null;
            this.imageRequests.set(artwork, (this.imageRequests.get(artwork) ?? 0) + 1);
            for (const e of [
                Node.EventType.TOUCH_START,
                Node.EventType.TOUCH_END,
                Node.EventType.TOUCH_MOVE,
                Node.EventType.TOUCH_CANCEL,
            ])
                node.off(e);
            for (const child of [...node.getChildByName('Status').children]) {
                child.removeFromParent();
                child.destroy();
            }
            node.setScale(1, 1, 1);
            this.itemPool.put(node);
        } else {
            node.removeFromParent();
            node.destroy();
        }
    }
    reset(root = this.root): void {
        if (root === this.root) cancelAllLongPresses();
        // A turning menu page may still own tray tiles until the fold leaves the screen.
        for (const node of Array.from(this.pooled)) {
            if (!node.isChildOf(root)) continue;
            if (root !== this.root) node.resumeSystemEvents(true);
            this.release(node);
        }
        for (const node of [...root.children]) this.release(node);
    }
    destroy(): void {
        cancelAllLongPresses();
        this.itemPool.clear();
        this.photography.destroy();
    }
    tap(node: Node, action: () => void, hold?: () => void): void {
        let x = 0,
            y = 0,
            pointer = -1,
            moved = false;
        node.on(Node.EventType.TOUCH_START, (event: EventTouch) => {
            if (pointer !== -1) return;
            pointer = event.getID();
            const p = event.getUILocation();
            x = p.x;
            y = p.y;
            moved = false;
            if (hold) startLongPress(node, () => { pointer = -1; hold(); }, () => { pointer = -1; });
        });
        node.on(Node.EventType.TOUCH_MOVE, (event: EventTouch) => {
            if (event.getID() !== pointer) return;
            const p = event.getUILocation();
            moved ||= Math.hypot(p.x - x, p.y - y) > 16;
            if (moved && hold) cancelLongPress(node);
        });
        node.on(Node.EventType.TOUCH_CANCEL, (event: EventTouch) => {
            if (event.getID() !== pointer) return;
            pointer = -1;
            if (hold) cancelLongPress(node);
        });
        node.on(Node.EventType.TOUCH_END, (event: EventTouch) => {
            if (event.getID() !== pointer) return;
            pointer = -1;
            if (hold) cancelLongPress(node);
            if (!moved) action();
        });
    }
    pop(node: Node): void {
        if (!this.motion) return;
        const scale = node.scale.clone();
        node.setScale(scale.x * 0.74, scale.y * 0.74, 1);
        tween(node)
            .to(0.14, { scale: new Vec3(scale.x, scale.y, 1) }, { easing: 'backOut' })
            .start();
    }
    frame(key: string): Promise<SpriteFrame | null> {
        if (!key) return Promise.resolve(null);
        if (!this.sprites.has(key)) {
            const [group, name] = key.split('/');
            const row = this.art.get(key);
            const bundleName = row?.bundle ?? (group === 'food' ? 'food-art' : group === 'dish' ? 'dish-art' : 'resources');
            const target = row?.loadKey ?? (bundleName === 'resources' ? 'art/' + key : name) + '/spriteFrame';
            const asset = (bundleName === 'resources' ? Promise.resolve(resources) : this.bundle(bundleName))
                .then(
                    (bundle) =>
                        new Promise<SpriteFrame>((resolve, reject) => {
                            bundle.load(target, SpriteFrame, (error, frame) =>
                                error ? reject(error) : resolve(frame),
                            );
                        }),
                )
                .catch(error => {
                    this.sprites.delete(key);
                    if (row && !this.failed.has(key)) {
                        this.failed.add(key);
                        console.warn('美术资源加载失败', row.artId, row.bundle, row.loadKey, error);
                    }
                    return null;
                });
            this.sprites.set(key, asset);
        }
        return this.sprites.get(key);
    }
    setArt(rows: ReadonlyMap<string, Art>): void {
        this.art.clear();
        for (const row of rows.values()) if (row.liveKey) this.art.set(row.liveKey, row);
    }
    contrast(root = this.root): void {
        for (const label of root.getComponentsInChildren(Label)) {
            const { r, g, b } = label.color;
            label.color = (r + g + b) / 3 < 160 ? new Color(25, 19, 13) : Color.WHITE;
            label.enableOutline = true;
            label.outlineColor = (r + g + b) / 3 < 160 ? new Color(255, 250, 231) : new Color(50, 28, 15);
            label.outlineWidth = 1;
        }
    }
    private bundle(name: string): Promise<AssetManager.Bundle> {
        if (!this.bundles.has(name))
            this.bundles.set(
                name,
                new Promise((resolve, reject) =>
                    assetManager.loadBundle(name, (error, bundle) => {
                        if (!error) resolve(bundle);
                        else {
                            this.bundles.delete(name);
                            reject(error);
                        }
                    }),
                ),
            );
        return this.bundles.get(name);
    }
}

import { Color, EditBox, Graphics, isValid, Mask, Node, ScrollView, Sprite, UIOpacity, UITransform, Vec3 } from 'cc';
import type { Kit } from './Kit';
import type { Overlay, Route } from './LabApp';

type Turn = 'tab' | 'page' | 'open' | 'close' | 'serve';
const duration: Record<Turn, number> = { tab: .46, page: .22, open: .34, close: .18, serve: .68 };
const clamp = (v: number) => Math.min(1, Math.max(0, v));
function ease(v: number): number { const t = clamp(v); return t * t * (3 - 2 * t); }
const ink = (hex: string) => new Color().fromHEX(hex);
const paper = ink('#FFEDCB'), cream = ink('#FFF8E4'), honey = ink('#E7B965'), bronze = ink('#AA743C');
const red = ink('#AD432C'), shadow = ink('#50281F33');

function layer(parent: Node, name: string): Node {
    const n = new Node(name);
    n.layer = parent.layer;
    n.addComponent(UITransform).setAnchorPoint(0, 1);
    parent.addChild(n);
    return n;
}

function opacity(n: Node): UIOpacity { return n.getComponent(UIOpacity) ?? n.addComponent(UIOpacity); }

function retainView(node: Node, host: Node): void {
    node.setParent(host, true);
    node.pauseSystemEvents(true);
    for (const scroll of node.getComponentsInChildren(ScrollView)) scroll.enabled = false;
    for (const field of node.getComponentsInChildren(EditBox)) field.enabled = false;
}

function illustration(kit: Kit, parent: Node, name: string, key: string): Sprite {
    const sprite = layer(parent, name).addComponent(Sprite);
    sprite.sizeMode = Sprite.SizeMode.CUSTOM;
    sprite.trim = false;
    void kit.frame(key).then(frame => { if (frame && isValid(sprite, true)) sprite.spriteFrame = frame; });
    return sprite;
}

function rect(g: Graphics, color: Color, x: number, y: number, w: number, h: number): void {
    g.fillColor = color;
    g.rect(x, y, w, h);
    g.fill();
}

// The bound edge of the book is visible only when switching between the two main tabs.
function fold(g: Graphics, span: number, breadth: number): void {
    function ribbon(near: number, far: number, color: Color): void {
        g.fillColor = color;
        g.moveTo(near * .28, 0);
        g.bezierCurveTo(near * 1.3, -span * .26, near, -span * .73, near * .37, -span);
        g.lineTo(far * .37, -span);
        g.bezierCurveTo(far, -span * .73, far * 1.3, -span * .26, far * .28, 0);
        g.close(); g.fill();
    }
    ribbon(0, breadth * .45, shadow);
    ribbon(-breadth, 0, bronze);
    ribbon(-breadth * .84, 0, honey);
    ribbon(-breadth * .61, 0, paper);
    ribbon(-breadth * .25, 0, cream);
}

// Two ruled paper leaves part over the actual panel, keeping its controls in their final positions.
function openLeaves(g: Graphics, w: number, h: number, t: number, leaves: Sprite[]): void {
    const cover = w * .5 * (1 - ease(t));
    if (leaves.every(leaf => leaf.spriteFrame)) {
        leaves[0].fillRange = cover / w;
        leaves[1].fillStart = 1 - cover / w;
        leaves[1].fillRange = cover / w;
    } else {
        rect(g, paper, 0, -h, cover, h);
        rect(g, paper, w - cover, -h, cover, h);
    }
    if (cover < 1) return;
    for (const x of [0, w - cover]) {
        rect(g, red, x, -5, cover, 5);
        rect(g, honey, x, -h + 4, cover, 1.4);
        rect(g, honey, x, -9, cover, 1.4);
    }
    const edge = Math.min(cover, 7 * Math.sin(t * Math.PI) + 1);
    rect(g, honey, cover - edge, -h, edge, h);
    rect(g, cream, w - cover, -h, edge, h);
    rect(g, bronze, w - cover, -h, Math.min(1, cover), h);
}

function coveredBowl(kit: Kit, parent: Node): [Node, Node] {
    const bowl = illustration(kit, parent, 'CoveredBowl', 'unknown').node;
    const lid = layer(parent, 'PorcelainLid');
    const copy = illustration(kit, lid, 'Glaze', 'unknown');
    for (const n of [bowl, lid, copy.node]) n.getComponent(UITransform).setContentSize(256, 256);
    // The lower curve follows the gold seam of the existing concealed-recipe illustration.
    lid.addComponent(Mask).type = Mask.Type.GRAPHICS_STENCIL;
    const cut = lid.getComponent(Graphics);
    cut.clear(); cut.moveTo(0, 0); cut.lineTo(256, 0); cut.lineTo(256, -108);
    cut.bezierCurveTo(250, -138, 188, -154, 128, -154);
    cut.bezierCurveTo(65, -154, 6, -139, 0, -108);
    cut.close(); cut.fill();
    return [bowl, lid];
}

interface Location {
    page: string; sheet: string; pageDepth: number; sheetDepth: number; id: string; sheetId?: string;
}

export class MenuTransition {
    private last?: Location;
    private kit: Kit;
    private stage?: Node;
    private art: Graphics;
    private clip?: UITransform;
    private kind: Turn;
    private reverse = false;
    private elapsed = 0;
    private width = 0;
    private height = 0;
    private content?: Node;
    private scrim?: UIOpacity;
    private panel?: UIOpacity;
    private initialPanel = 255;
    private initialScrim = 255;
    private captions: UIOpacity[] = [];
    private leaves: Sprite[] = [];
    private porcelain?: [Node, Node];

    prepare(kit: Kit, outgoing: Node | undefined, page: Route, pageDepth: number, sheet: Overlay | undefined,
        sheetDepth: number, enabled: boolean): void {
        const next: Location = { page: [page.id, page.key, page.mode, page.cookbookDishId].join('|'),
            sheet: sheet ? [sheet.id, sheet.key].join('|') : '', pageDepth, sheetDepth, id: page.id, sheetId: sheet?.id };
        const prev = this.last;
        this.last = next;
        if (!enabled || !outgoing || !prev || page.id === 'UI29') { this.finish(); return; }
        const pageChanged = prev.page !== next.page || prev.pageDepth !== pageDepth;
        if (!pageChanged && prev.sheet === next.sheet && prev.sheetDepth === sheetDepth) return;
        const closingDuringOpen = this.stage && this.kind === 'open' && !pageChanged && sheetDepth < prev.sheetDepth;
        this.initialPanel = closingDuringOpen ? this.panel?.opacity ?? 255 : 255;
        this.initialScrim = closingDuringOpen ? this.scrim?.opacity ?? 255 : 255;
        this.finish();
        this.kit = kit;
        this.reverse = page.id === 'UI02';
        if (sheet?.id === 'UI10' || page.id === 'UI16') this.kind = 'serve';
        else if (pageChanged || prev.sheetId === 'UI10') {
            this.kind = (prev.id === 'UI02' && page.id === 'UI18') || (prev.id === 'UI18' && page.id === 'UI02') ? 'tab' : 'page';
        } else this.kind = next.sheetDepth < prev.sheetDepth ? 'close' : 'open';

        const box = outgoing.getComponent(UITransform);
        this.width = box.width;
        this.height = box.height;
        const stage = this.stage = layer(kit.root.parent, 'MenuTransition');
        stage.setPosition(kit.root.position);
        stage.setScale(kit.root.scale);
        stage.getComponent(UITransform).setContentSize(this.width, this.height);
        if (this.kind === 'tab') {
            const viewport = layer(stage, 'TurningPage');
            this.clip = viewport.getComponent(UITransform);
            this.clip.setAnchorPoint(this.reverse ? 1 : 0, 1);
            this.clip.setContentSize(this.width, this.height);
            viewport.setPosition(this.reverse ? this.width : 0, 0);
            viewport.addComponent(Mask);
            for (const child of [...kit.root.children]) retainView(child, viewport);
        } else if (this.kind === 'close') {
            const old = [...kit.root.children].reverse().find(n => n.name === prev.sheetId);
            const card = old?.getChildByName('Sheet');
            if (!card) { this.finish(); return; }
            retainView(old, stage);
            this.scrim = opacity(old.getChildByName('Scrim'));
            this.panel = opacity(card);
        }
        if (this.kind !== 'close') this.art = layer(stage, 'PaperAndFoil').addComponent(Graphics);
        if (this.kind === 'open') {
            for (const name of ['LeftBrocade', 'RightBrocade']) {
                const leaf = illustration(kit, stage, name, 'brocade');
                leaf.type = Sprite.Type.FILLED;
                leaf.fillType = Sprite.FillType.HORIZONTAL;
                leaf.node.setSiblingIndex(0);
                this.leaves.push(leaf);
            }
        } else if (this.kind === 'serve' && sheet?.id === 'UI10') {
            this.porcelain = coveredBowl(kit, this.art.node);
        }
        this.elapsed = 0;
    }

    private bindPage(surface: Node): void {
        // Decorate only the incoming layout. The heading, tab bar and home photograph read at full contrast immediately.
        const body = surface.getChildByName('Sheet') ?? surface.getChildByName('SafeArea') ?? surface;
        const fixed = ['Title', 'Header', 'MenuHeader', 'ServingHeader', 'KitchenHeader', 'Navigation', 'Back', 'Help',
            'Backdrop', 'TitlePlaque', 'Handle'];
        this.captions = body.children.filter(n => n.active && !fixed.includes(n.name) && !n.name.endsWith('Rule') &&
            !n.getComponent(UIOpacity)).map(opacity);
        const rule = body.getChildByName('MenuHeaderRule') ?? body.getChildByName('ServingHeaderRule') ??
            body.getChildByPath('Header/LowerRule');
        this.art.node.active = !!rule?.activeInHierarchy;
        if (!this.art.node.active) return;
        const box = rule.getComponent(UITransform);
        const centre = box.convertToWorldSpaceAR(new Vec3(box.width * (.5 - box.anchorX), box.height * (.5 - box.anchorY)));
        this.art.node.setPosition(this.stage.getComponent(UITransform).convertToNodeSpaceAR(centre));
    }

    // Same-surface renders (clock, selection, settings) rebind to the current frame of an in-flight entrance.
    bind(surface: Node): void {
        if (!this.stage) return;
        if (this.kind === 'page' || this.kind === 'open' || this.kind === 'serve') {
            this.stage.setPosition(this.kit.root.position);
            this.stage.setScale(this.kit.root.scale);
            if (this.kind === 'page') this.bindPage(surface);
            else if (this.kind === 'open') {
                this.content = surface.getChildByName('Sheet');
                if (!this.content) { this.finish(); return; }
                this.panel = opacity(this.content);
                this.scrim = opacity(surface.getChildByName('Scrim'));
                for (const leaf of this.leaves) {
                    leaf.node.setPosition(this.content.position);
                    leaf.node.getComponent(UITransform).setContentSize(this.content.getComponent(UITransform).contentSize);
                }
            } else {
                const discovery = surface.name === 'UI10';
                this.content = surface.getChildByPath(discovery ? 'Display/Artwork' : 'Report/Artwork');
                if (!this.content) { this.finish(); return; }
                const paths = discovery ? ['Category', 'Name', 'Record', 'Continue', 'Book'] :
                    ['Report/Stars', 'Report/Score', 'Goals', 'Discoveries', 'Next', 'Levels', 'Replay'];
                this.captions = paths.map(path => surface.getChildByPath(path)).filter(n => n?.active).map(opacity);
            }
        }
        this.draw();
    }

    tick(dt: number): void {
        if (!this.stage) return;
        this.elapsed += dt;
        if (this.elapsed >= duration[this.kind]) this.finish();
        else this.draw();
    }

    private draw(): void {
        const p = clamp(this.elapsed / duration[this.kind]), e = ease(p);
        if (this.kind === 'close') {
            this.panel.opacity = this.initialPanel * (1 - ease(p / .82));
            this.scrim.opacity = this.initialScrim * (1 - e);
            return;
        }
        const g = this.art;
        g.clear();
        if (this.kind === 'page') {
            for (const section of this.captions) section.opacity = 185 + 70 * e;
            if (g.node.active) {
                const half = 6 + 37 * e;
                opacity(g.node).opacity = 210 * Math.sin(Math.PI * p);
                rect(g, honey, -half, -1, half * 2, 2);
            }
            return;
        }
        if (this.kind === 'tab') {
            this.clip.width = this.width * (1 - e);
            g.node.setPosition(this.width * (this.reverse ? e : 1 - e), 0);
            g.node.setScale(this.reverse ? -1 : 1, 1, 1);
            fold(g, this.height, Math.sin(p * Math.PI) * 39);
            return;
        }
        const box = this.content.getComponent(UITransform);
        if (this.kind === 'open') {
            this.scrim.opacity = 255 * ease(p / .72);
            this.panel.opacity = 255 * ease(p / .33);
            g.node.setPosition(this.content.position);
            const alpha = 255 * ease(p / .14);
            opacity(g.node).opacity = alpha;
            this.leaves.forEach(leaf => { opacity(leaf.node).opacity = alpha; });
            openLeaves(g, box.width, box.height, p, this.leaves);
        } else {
            // Convert the artwork centre from its nested card into the overlay's local space.
            const centre = this.stage.getComponent(UITransform).convertToNodeSpaceAR(this.content.worldPosition);
            g.node.setPosition(centre.x + box.width * (.5 - box.anchorX), centre.y + box.height * (.50 - box.anchorY));
            const radius = Math.min(box.width * .32, box.height * .36);
            if (this.porcelain) {
                const [bowl, lid] = this.porcelain, lift = ease((p - .14) / .72);
                bowl.setScale(radius / 128, radius / 128, 1);
                lid.setScale(bowl.scale);
                bowl.setPosition(-radius, radius);
                lid.setPosition(-radius + lift * radius * .16, radius + lift * radius * .78);
                lid.angle = -7 * lift;
                opacity(bowl).opacity = 255 * (1 - ease((p - .06) / .26));
                opacity(lid).opacity = 255 * (1 - ease((p - .40) / .47));
            } else {
                // A fine oval of gold opens over the served dish as its score and stars appear.
                opacity(g.node).opacity = 255 * Math.sin(Math.PI * p) * (1 - p);
                for (const offset of [0, 7]) {
                    g.lineWidth = offset ? 1 : 2.3;
                    g.strokeColor = offset ? cream : honey;
                    g.ellipse(0, 0, radius * (.60 + .95 * e) + offset, radius * (.34 + .51 * e) + offset);
                    g.stroke();
                }
            }
            this.captions.forEach((o, i) => { o.opacity = 255 * ease((p - .12 - i * .043) / .43); });
        }
    }

    finish(): void {
        const stage = this.stage;
        if (!stage) return;
        for (const o of [this.scrim, this.panel, ...this.captions]) if (o && isValid(o, true)) o.opacity = 255;
        if (isValid(stage, true)) {
            this.kit.reset(stage);
            stage.removeFromParent();
            stage.destroy();
        }
        this.stage = this.clip = this.content = this.scrim = this.panel = undefined;
        this.art = this.porcelain = undefined;
        this.leaves = [];
        this.captions = [];
    }
}

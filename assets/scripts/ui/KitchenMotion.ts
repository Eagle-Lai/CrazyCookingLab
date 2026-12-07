import { Button, EffectAsset, isValid, Material, Node, Rect, resources, Size, Sprite, SpriteFrame, UIOpacity, UITransform, Vec4 } from 'cc';
import type { LabApp, PageId, SheetId } from './LabApp';

enum Ink {
    Steam, Curl, Star, Light, Leaf, Sesame, Anise, Dust, Fire, Core, Book, Page, Foil, Ripple, Chili, Bowl,
    Wok, Pot, Stream, Burner, Medallion, Rays, Trail, Gleam, Cup, Mist, Ribbon, Embers,
}
const turn = Math.PI * 2;
const wave = (p: number) => Math.sin(turn * p);
const fade = (p: number) => Math.sin(Math.PI * p) ** 1.5;
const clamp = (n: number) => Math.max(0, Math.min(1, n));
type Pose = (x: number, y: number, alpha: number, angle?: number, sx?: number, sy?: number) => void;
type Choreography = (phase: number, pose: Pose, box: UITransform) => void;

export class KitchenMotion {
    private frames: SpriteFrame[] = [];
    private retryEffectsAt = 0;
    private readonly updates = new Set<(time: number) => void>();
    private revision = 0;
    private clock = 0;
    private elapsed = 0;
    private intensity = 1;
    private glaze?: Material;
    private signatureGlaze?: Material;
    private hearthFlame?: Material;
    private readonly burn = new Vec4();
    private readonly litMaterials = new Set<Material>();
    private readonly finish = new Vec4();

    present(app: LabApp, surface: Node, id: PageId | SheetId): void {
        const revision = ++this.revision;
        this.updates.clear();
        this.litMaterials.clear();
        if (!app.kit.motion) return;
        this.intensity = app.progress?.profile.settings.highContrast ? .62 : 1;
        if (this.frames.length && ((this.glaze && this.hearthFlame) || Date.now() < this.retryEffectsAt)) {
            this.compose(app, surface, id);
            return;
        }
        const loadEffect = (name: string) => new Promise<EffectAsset | null>(resolve =>
            resources.load('art/' + name, EffectAsset, (err, effect) => resolve(err ? null : effect)));
        const atlases = Promise.all(['kitchenMotion', 'kitchenTheatre'].map(key => app.kit.frame(key)));
        void Promise.all([atlases, loadEffect('foodFinish'), loadEffect('stoveFlame')]).then(([sheets, effect, flame]) => {
            if (sheets.some(sheet => !sheet) || revision !== this.revision || !isValid(surface, true)) return;
            if (!effect || !flame) this.retryEffectsAt = Date.now() + 1500;
            if (effect && !this.glaze) {
                this.glaze = new Material();
                this.glaze.initialize({ effectAsset: effect, defines: { USE_TEXTURE: true } });
                this.signatureGlaze = new Material();
                this.signatureGlaze.initialize({ effectAsset: effect, defines: { USE_TEXTURE: true, SIGNATURE_SAUCE: true } });
            }
            if (flame && !this.hearthFlame) {
                this.hearthFlame = new Material();
                this.hearthFlame.initialize({ effectAsset: flame });
            }
            for (const sheet of this.frames.length ? [] : sheets) {
                const size = sheet.rect.width / 4, count = Math.round(sheet.rect.height / size) * 4;
                for (let i = 0; i < count; i++) {
                    const frame = new SpriteFrame();
                    frame.reset({ texture: sheet.texture, originalSize: new Size(size, size),
                        rect: new Rect(sheet.rect.x + i % 4 * size, sheet.rect.y + Math.floor(i / 4) * size, size, size) });
                    frame.packable = false;
                    this.frames.push(frame);
                }
            }
            this.compose(app, surface, id);
        });
    }

    tick(dt: number): void {
        if (!this.updates.size && !this.litMaterials.size) return;
        this.clock += Math.min(dt, .1);
        this.elapsed += dt;
        if (this.elapsed < 1 / 30) return;
        this.elapsed %= 1 / 30;
        this.finish.set((this.clock / 3.8) % 1, (this.clock / 2.35) % 1, this.intensity, 0);
        for (const material of this.litMaterials) material.setProperty('finish', this.finish);
        for (const update of this.updates) update(this.clock);
    }

    dispose(): void {
        this.revision++;
        this.updates.clear();
        this.litMaterials.clear();
        this.glaze?.destroy();
        this.signatureGlaze?.destroy();
        this.hearthFlame?.destroy();
        for (const frame of this.frames) frame.destroy();
        this.frames.length = 0;
    }

    private track(node: Node, update: (time: number) => void): void {
        this.updates.add(update);
        node.once(Node.EventType.NODE_DESTROYED, () => this.updates.delete(update));
        update(this.clock);
    }

    private loop(parent: Node, ink: Ink, w: number, h: number, seconds: number, offset: number,
        motion: Choreography): Node {
        const node = new Node('KitchenFX-' + Ink[ink]);
        node.layer = parent.layer;
        parent.addChild(node);
        const sprite = node.addComponent(Sprite);
        sprite.sizeMode = Sprite.SizeMode.CUSTOM;
        sprite.spriteFrame = this.frames[ink];
        node.getComponent(UITransform).setContentSize(w, h);
        const opacity = node.addComponent(UIOpacity);
        const bounds = parent.getComponent(UITransform);
        const pose: Pose = (x, y, alpha, angle = 0, sx = 1, sy = sx) => {
            node.setPosition(x - bounds.anchorX * bounds.width, (1 - bounds.anchorY) * bounds.height - y);
            node.angle = angle;
            node.setScale(sx, sy, 1);
            opacity.opacity = Math.round(255 * alpha * this.intensity);
        };
        this.track(node, time => motion((time / seconds + offset) % 1, pose, bounds));
        return node;
    }

    private stage(parent: Node, x: number, y: number, width: number, height: number): Node {
        const node = new Node('KitchenStage');
        node.layer = parent.layer;
        parent.addChild(node);
        const box = node.addComponent(UITransform);
        box.setAnchorPoint(0, 1);
        box.setContentSize(width, height);
        node.setPosition(x, -y);
        return node;
    }

    private lightFood(photo: Node, signature = false): void {
        const material = signature ? this.signatureGlaze : this.glaze;
        if (!material) return;
        photo.getComponent(Sprite).customMaterial = material;
        this.litMaterials.add(material);
    }

    private steam(parent: Node, x: number, y: number, size: number, count = 3): void {
        this.loop(parent, Ink.Mist, size * 1.38, size * 1.18, 2.45, .33, (p, pose, b) =>
            pose(b.width * x + size * .22 * wave(p), b.height * y - size * (.23 + .69 * p),
                fade(p) * .81, 16 * wave(p), .67 + .62 * p));
        for (let i = 0; i < count; i++) {
            const side = i - (count - 1) / 2;
            this.loop(parent, i % 2 ? Ink.Curl : Ink.Steam, size * .88, size * 1.14, 2.05 + i * .34, .27 + i / count,
                (p, pose, box) => pose(box.width * x + size * (.17 * side + .24 * wave(p + i * .19)),
                    box.height * y - size * (.20 + .80 * p), fade(p) * .97, -19 * wave(p + .23 * i),
                    .64 + p * .79, .58 + p * .76));
        }
    }

    private spices(parent: Node, spices: Ink[], y = .55): void {
        spices.forEach((ink, i) => {
            const left = i % 2 === 0;
            const size = ink === Ink.Sesame ? 14 : ink === Ink.Dust ? 22 : 29;
            this.loop(parent, ink, size, size, 2.65 + i * .39, .18 + i * .31, (p, pose, box) => {
                const travel = Math.min(box.height * .72, 160);
                pose(box.width * (left ? .08 : .92) + (left ? 1 : -1) * (p * 30 + 15 * wave(p)),
                    box.height * y + travel * (.5 - p) + i % 3 * 4, .97 * fade(p),
                    (left ? 1 : -1) * (p * 205 - 70), .75 + .38 * Math.sin(Math.PI * p));
            });
        });
    }

    private glints(parent: Node, points: number[][], size = 16, delay = 0): void {
        points.forEach(([x, y], i) => {
            this.loop(parent, Ink.Star, size * 1.35, size * 1.35, 2.25 + .32 * i, .24 + i * .43 + delay, (p, pose, box) => {
                const light = p < .64 ? fade(p / .64) : 0;
                pose(box.width * x, box.height * y, light, 51 * p, .24 + light * 1.13);
            });
        });
    }

    // Keep the highlight inside the rim, including on small or disabled controls.
    private rim(parent: Node): void {
        if (!parent.activeInHierarchy || parent.getComponent(Button)?.interactable === false) return;
        const bounds = parent.getComponent(UITransform);
        const width = Math.min(95, bounds.width * .45);
        this.loop(parent, Ink.Light, width, 22, 2.45, .14, (p, pose, box) => {
            const u = Math.min(p / .87, 1), margin = width / 2 + 3;
            pose(margin + (box.width - 2 * margin) * u, Math.min(2.2, box.height / 2), fade(u));
        });
        if (parent.getComponent(Button)) this.scanLight(parent, .57);
    }

    private scanLight(parent: Node, strength: number): void {
        const box = parent.getComponent(UITransform);
        const width = Math.min(box.width * .45, 106);
        this.loop(parent, Ink.Gleam, width, box.height * .94, 2.8, .13, (p, pose, b) =>
            pose(width / 2 + (b.width - width) * p, b.height / 2, fade(p) * strength)).setSiblingIndex(0);
    }

    private fire(parent: Node): void {
        for (const ink of [Ink.Fire, Ink.Core]) {
            this.loop(parent, ink, 15, 20, ink === Ink.Fire ? 1.63 : 1.12, .2, (p, pose, box) =>
                pose(11, box.height * .53, .95, 4 * wave(p), 1 - wave(p) * .09, 1 + wave(p) * .11));
        }
    }

    private toss(parent: Node, x: number, y: number, size: number): void {
        const beat = 1.86;
        const lift = (p: number) => Math.sin(Math.PI * clamp((p - .08) / .63));
        this.loop(parent, Ink.Dust, size * 1.34, size * .39, beat, 0, (p, pose, b) =>
            pose(b.width * x, b.height * y + size * .23, .75, 0, 1 + .24 * lift(p), 1));
        this.loop(parent, Ink.Burner, size * .69, size * .40, beat, 0, (p, pose, b) => {
            const sy = .53 + .73 * lift(p);
            pose(b.width * x - size * .09, b.height * y + size * (.25 - .18 * sy), .96, 0, 1, sy);
        });
        this.loop(parent, Ink.Trail, size * .81, size * .64, beat, 0, (p, pose, b) =>
            pose(b.width * x - size * .12, b.height * y - size * .42, lift(p) ** 2 * .79, 14));
        this.loop(parent, Ink.Wok, size, size, beat, 0, (p, pose, b) =>
            pose(b.width * x + size * .072 * wave(p), b.height * y - size * .105 * lift(p),
                1, 5 + 18 * wave(p + .11)));
        [Ink.Chili, Ink.Leaf, Ink.Sesame, Ink.Anise, Ink.Leaf].forEach((ink, i) => {
            const side = i - 2, piece = size * (i === 2 ? .13 : .19);
            this.loop(parent, ink, piece, piece, beat, 0, (p, pose, b) => {
                const u = clamp((p - .10 - i * .024) / .66), arc = 4 * u * (1 - u);
                pose(b.width * x + size * (-.14 + side * .063 + arc * side * .12 + .19 * wave(u)),
                    b.height * y - size * (.13 + arc * (.60 + .085 * (i % 3))),
                    .98 * Math.min(1, arc * 9), side * 33 + u * (i % 2 ? 225 : -190), .83 + arc * .23);
            });
        });
    }

    private pour(parent: Node): void {
        const b = parent.getComponent(UITransform), size = Math.min(b.width * .51, b.height * .80);
        const cupX = b.width * .72, cupY = b.height * .75, potX = cupX - size * .68;
        const tilt = (p: number) => clamp(Math.min(p / .22, (1 - p) / .24));
        const potY = (p: number) => cupY - size * (.22 + tilt(p) * .27);
        const angle = (p: number) => -6 + 38 * tilt(p);
        this.loop(parent, Ink.Dust, size * 1.75, size * .29, 3.2, 0, (p, pose) =>
            pose((potX + cupX) / 2, cupY + size * .18, .55 + .18 * tilt(p)));
        this.loop(parent, Ink.Stream, 29, 1, 3.2, 0, (p, pose) => {
            const radians = angle(p) * Math.PI / 180;
            const tipX = potX + size * (.445 * Math.cos(radians) + .17 * Math.sin(radians));
            const tipY = potY(p) + size * (.445 * Math.sin(radians) - .17 * Math.cos(radians));
            const dx = cupX - tipX, dy = cupY - size * .054 - tipY;
            const flow = clamp(Math.min((p - .17) / .11, (.84 - p) / .08));
            pose(tipX + dx * flow / 2, tipY + dy * flow / 2, flow, Math.atan2(dx, dy) * 180 / Math.PI,
                .85 + .13 * wave(3 * p), Math.max(.01, Math.hypot(dx, dy) * flow));
        });
        this.loop(parent, Ink.Pot, size, size, 3.2, 0, (p, pose) =>
            pose(potX, potY(p), 1, -angle(p)));
        this.loop(parent, Ink.Cup, size * .63, size * .63, 3.2, 0, (p, pose) =>
            pose(cupX, cupY, 1));
        this.steam(parent, cupX / b.width, cupY / b.height, size * .50, 2);
        this.loop(parent, Ink.Ripple, size * .36, size * .11, 1.6, .1, (p, pose) =>
            pose(cupX, cupY - size * .056, fade(p), 0, .32 + p * .85, .52 + p * .50));
    }

    private hearth(board: Node): void {
        const material = this.hearthFlame;
        if (!material) return;
        const bounds = board.getComponent(UITransform);
        const height = 44;
        const strip = this.stage(board, 0, bounds.height - height - 1, bounds.width, height);
        strip.name = 'KitchenFX-Hearth';
        strip.setSiblingIndex(board.getChildByName('Tiles').getSiblingIndex());
        const sprite = strip.addComponent(Sprite);
        sprite.sizeMode = Sprite.SizeMode.CUSTOM;
        sprite.spriteFrame = this.frames[Ink.Fire];
        sprite.customMaterial = material;
        // Use the unpacked atlas quad as a carrier. The shader generates the entire flame field.
        const uv = sprite.spriteFrame.uv;
        material.setProperty('uvMap', new Vec4(uv[0], uv[1], 1 / (uv[6] - uv[0]), 1 / (uv[7] - uv[1])));
        this.track(strip, time => {
            this.burn.set(time, bounds.width / height, this.intensity, 0);
            material.setProperty('burn', this.burn);
        });
    }

    private turnPages(parent: Node): void {
        this.loop(parent, Ink.Rays, 83, 78, 12, .1, (p, pose, b) =>
            pose(b.width * .64, 46, .35, -p * 360));
        this.loop(parent, Ink.Book, 68, 61, 2.7, .1, (p, pose, b) =>
            pose(b.width * .64 + 5 * wave(p), 47 + 3 * wave(p + .26), 1, -7 + 7 * wave(p)));
        for (let i = 0; i < 3; i++) this.loop(parent, Ink.Page, 23, 38, 2.7, .1, (p, pose, b) => {
            const u = clamp((p - i * .12) / .57), width = Math.cos(Math.PI * u);
            pose(b.width * .64 + 5 * wave(p) + width * 12, 43 - 11 * Math.sin(Math.PI * u) + 3 * wave(p + .26),
                fade(u), -7 + 7 * wave(p) + width * 7, width, 1);
        });
        this.loop(parent, Ink.Medallion, 39, 39, 2.7, .1, (p, pose, b) => {
            const u = clamp((p - .50) / .5);
            pose(b.width * .73, 65 - 12 * (1 - u) ** 3, fade(u), -18 + 34 * u, 1.34 - .62 * u);
        });
    }

    private menuPhotos(viewport: Node, album: boolean): void {
        const content = viewport.getChildByName('Content');
        if (album) {
            const focus = (card: Node) => this.lightFood(card.getChildByName('Artwork'));
            for (const card of content.children) focus(card);
            content.on(Node.EventType.CHILD_ADDED, focus);
        }
        // The album recycles rows. Keep two lights inside the scroll mask and follow the visible photos.
        for (let column = 0; column < (album ? 2 : 1); column++) {
            let offset = NaN, target: Node | null = null;
            this.loop(viewport, album ? Ink.Gleam : Ink.Mist, album ? 72 : 90, album ? 94 : 97,
                2.85 + column * .41, .22 + column * .46, (p, pose, box) => {
                    if (offset !== content.position.y || !isValid(target, true)) {
                        offset = content.position.y;
                        target = null;
                        let best = Infinity;
                        for (const card of content.children) {
                            if (album && (card.position.x > 0) !== (column === 1)) continue;
                            const photo = card.getChildByName(album ? 'Mat' : 'Cover');
                            if (!photo) continue;
                            const top = -offset - card.position.y - photo.position.y;
                            if (top >= -8 && top < best && top < box.height - 24) {
                                best = top;
                                target = photo;
                            }
                        }
                    }
                    if (!target) { pose(0, 0, 0); return; }
                    const card = target.parent, photo = target.getComponent(UITransform);
                    const x = card.position.x + target.position.x + photo.width * (album ? .21 + p * .59 : .78);
                    const y = -offset - card.position.y - target.position.y + photo.height * .55;
                    if (album) {
                        pose(x, y - photo.height * .05, fade(p) * .24);
                    } else {
                        pose(x + 15 * wave(p), y - p * 35, fade(p) * .94, 14 * wave(p), .65 + p * .60);
                    }
                });
        }
    }

    private celebrate(parent: Node): void {
        const box = parent.getComponent(UITransform), diameter = Math.min(box.width, box.height) * .90;
        this.loop(parent, Ink.Rays, diameter, diameter, 15, 0, (p, pose, b) =>
            pose(b.width * .5, b.height * .5, .37 + .12 * wave(3 * p), -360 * p));
        this.loop(parent, Ink.Medallion, diameter, diameter, 3.25, .18, (p, pose, b) =>
            pose(b.width * .5, b.height * .5, fade(p) * .82, p * 32, .50 + .60 * p));
        for (let i = 0; i < 14; i++) {
            const left = i % 2 === 0, ink = i % 4 === 1 ? Ink.Ribbon : i % 3 === 1 ? Ink.Star : Ink.Foil;
            const size = ink === Ink.Ribbon ? 36 : 12 + i % 5;
            this.loop(parent, ink, size, size, 2.15 + .13 * (i % 4), .07 + i * .19, (p, pose, b) =>
                pose(b.width * ((left ? .045 : .955) + (left ? 1 : -1) * p * (.20 + .055 * (i % 5))),
                    b.height * (.83 - (.50 + .087 * (i % 4)) * 4 * p * (1 - p) + .09 * p),
                    Math.min(1, 6 * p, 5 * (1 - p)), p * 245 + i * 27,
                    .52 + .48 * Math.abs(wave(p + i)), 1));
        }
        this.glints(parent, [[.15, .33], [.84, .42], [.26, .77]], 24);
    }

    private compose(app: LabApp, root: Node, id: PageId | SheetId): void {
        const at = (path: string) => root.getChildByPath(path);
        const toast = app.kit.root.getChildByName('UI27');
        if (toast) this.rim(toast);
        const header = at('MenuHeader') ?? at('ServingHeader') ?? at('Sheet/KitchenHeader');
        if (header) {
            this.scanLight(header, .53);
            this.steam(header, .91, .75, 44, 2);
            this.spices(header, [Ink.Sesame, id === 'UI25' ? Ink.Chili : Ink.Dust], .59);
            this.rim(at('MenuHeaderRule') ?? at('ServingHeaderRule') ?? at('Sheet/TitlePlaque'));
        }
        const sheet = at('Sheet');
        if (sheet) {
            const width = sheet.getComponent(UITransform).width;
            const inspect = id === 'UI26' || id === 'UI30';
            const height = Math.min(inspect ? 87 : 135, -sheet.position.y - 10);
            const stageWidth = inspect ? 115 : 202;
            const stage = this.stage(sheet, inspect ? width - stageWidth - 6 : (width - stageWidth) / 2,
                -height, stageWidth, height);
            if (id === 'UI15' || id === 'UI17' || id === 'UI23') this.pour(stage);
            else this.toss(stage, .50, .77, height * .78);
        }
        switch (id) {
        case 'UI01':
        case 'UI02': {
            const photo = at('Backdrop/Artwork');
            this.lightFood(photo, true);
            this.steam(photo, .39, .55, 118, 4);
            this.steam(photo, .68, .50, 76, 2);
            if (id === 'UI02') {
                for (const entry of ['LevelSelect', 'Local', 'Dark'])
                    this.lightFood(at('SafeArea/Controls/' + entry + '/Enter/Artwork'));
            }
            this.rim(at(id === 'UI01' ? 'SafeArea/Loading/Progress' : 'SafeArea/Controls/Campaign/Enter'));
            break;
        }
        case 'UI03':
            ['Campaign', 'Local', 'Dark'].forEach(name => this.lightFood(at(name + '/Artwork')));
            this.steam(at('Campaign/Artwork'), .58, .68, 65);
            this.spices(at('Local/Artwork'), [Ink.Leaf, Ink.Sesame]);
            this.spices(at('Dark/Artwork'), [Ink.Anise, Ink.Chili]);
            break;
        case 'UI04':
        case 'UI25':
            this.spices(at('Chapter/LocalScene'), id === 'UI25' ? [Ink.Chili, Ink.Anise, Ink.Dust] : [Ink.Leaf, Ink.Sesame]);
            this.menuPhotos(at('Levels/Viewport'), false);
            this.rim(at('Enter'));
            break;
        case 'UI05':
            this.lightFood(at('Order/Artwork'));
            this.steam(at('Order/Artwork'), .56, .78, 105);
            this.glints(at('Order/Artwork'), [[.28, .67], [.77, .37]]);
            this.rim(at('Start'));
            break;
        case 'UI07': {
            this.hearth(at('Board'));
            this.toss(header, .736, .71, 49);
            this.fire(at('Board/BoardHeader'));
            this.rim(at('Board/BoardHeaderRule'));
            const frost = at('Board/Tiles').children.filter(tile => tile.name.startsWith('UI12 冰封 ')).slice(-2);
            frost.forEach((tile, i) => this.glints(tile.getChildByName('StateBacking'), [[.9, .18]], 15, i * .42));
            const empty = at('Tray/Slots').children.filter(node => node.name === 'TraySlot');
            empty.forEach((slot, i) => this.loop(slot, Ink.Ripple, 39, 36, 2.12, .42 - i * .11 + 1,
                (p, pose, box) => {
                    const u = Math.min(1, p / .53);
                    pose(box.width / 2, box.height / 2, fade(u), 34 * u, .49 + .62 * u);
                }));
            if (empty.length) this.loop(empty[0], Ink.Embers, 38, 38, 3.0, .2, (p, pose, b) =>
                pose(b.width / 2, b.height / 2, .38 + .29 * wave(p), p * 360));
            this.rim(at('Offer').active ? at('Offer') : at('OfferWithPair'));
            break;
        }
        case 'UI10':
        case 'UI16': {
            const photo = at(id === 'UI10' ? 'Display/Artwork' : 'Report/Artwork');
            this.lightFood(photo);
            this.steam(photo, .55, .67, 100);
            this.celebrate(photo);
            this.rim(at(id === 'UI10' ? 'Continue' : 'Next'));
            break;
        }
        case 'UI18':
            this.turnPages(at('SafeArea'));
            this.menuPhotos(at('SafeArea/Recipes/Viewport'), true);
            this.rim(at('SafeArea/MenuHeaderRule'));
            if (at('SafeArea/EmptyBowl')) this.glints(at('SafeArea/EmptyBowl'), [[.44, .31], [.68, .68]]);
            break;
        case 'UI19':
        case 'UI20': {
            const photo = at('Hero/Artwork');
            if (app.hidden(app.config.recipes.get(app.page.key))) {
                this.glints(photo, [[.32, .40], [.63, .29], [.68, .71]], 26);
                this.loop(photo, Ink.Medallion, 1, 1, 6.0, .14, (p, pose, b) => {
                    const d = Math.min(b.width, b.height) * (.80 + .12 * wave(p));
                    pose(b.width / 2, b.height / 2, .57 + .19 * wave(p), p * 90, d);
                });
            } else {
                this.lightFood(photo);
                this.steam(photo, .52, .72, 115);
            }
            this.rim(at('Enter'));
            break;
        }
        case 'UI21':
        case 'UI24':
        case 'UI28': {
            const photo = at(id === 'UI21' ? 'KitchenStillLife' : id === 'UI24' ? 'SavedDish' : 'Lab/Logo');
            this.lightFood(photo);
            this.steam(photo, .47, .70, id === 'UI21' ? 56 : 86);
            this.glints(photo, [[.72, .55]]);
            break;
        }
        case 'UI22':
            this.pour(this.stage(header, 257, 3, 109, 69));
            this.rim(at('Return'));
            break;
        case 'UI29':
            this.rim(at('Problem'));
            this.pour(this.stage(at('Problem'), 72, -113, 199, 113));
            break;
        case 'UI06':
            this.rim(at('Sheet/Confirm'));
            break;
        case 'UI09':
            this.glints(at('Sheet/Artwork'), [[.28, .40], [.68, .34]], 18);
            break;
        case 'UI08':
        case 'UI11':
            this.rim(at('Sheet/Confirm'));
            break;
        case 'UI26':
            this.rim(at('Sheet/Confirm'));
            break;
        case 'UI13':
            this.rim(at('Sheet/Return'));
            break;
        case 'UI15':
            this.rim(at('Sheet/Continue'));
            break;
        case 'UI17':
        case 'UI23':
            break;
        }
    }
}

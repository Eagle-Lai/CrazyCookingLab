import { language, t } from './Language';
import { Color, Graphics, Label, Node, Sprite, tween, UIOpacity, UITransform } from 'cc';
import type { Item } from '../domain/Recipes';
import type { LabApp } from './LabApp';
import { palette, View } from './Kit';

function part(parent: Node, name: string, x: number, y: number, w: number, h: number): Node {
    const node = new Node(name);
    node.layer = parent.layer;
    parent.addChild(node);
    node.setPosition(x, -y);
    const box = node.addComponent(UITransform);
    box.setAnchorPoint(0, 1);
    box.setContentSize(w, h);
    return node;
}

function ink(hex: string): Color { return new Color().fromHEX(hex); }

// 小牌面按单词换行，避免引擎将一个英文单词的末尾挤到下一行。
export function tileCaption(source: string, lineLength: number): string {
    const name = t(source);
    if (language !== 'en' || name.length <= lineLength || !name.includes(' ')) return name;
    const words = name.split(' ');
    const lines = Math.min(3, words.length, Math.ceil(name.length / lineLength));
    const result: string[] = [];
    let rest = name;
    for (let n = lines; n > 1; n--) {
        const middle = rest.length / n;
        const left = rest.lastIndexOf(' ', middle), right = rest.indexOf(' ', middle);
        const split = left < 0 || (right >= 0 && right - middle < middle - left) ? right : left;
        if (split < 0) break;
        result.push(rest.slice(0, split));
        rest = rest.slice(split + 1);
    }
    return [...result, rest].join('\n');
}

function slab(g: Graphics, x: number, y: number, w: number, h: number, r: number, color: string): void {
    g.fillColor = ink(color);
    g.roundRect(x, -y-h, w, h, r);
    g.fill();
}

function textOn(root: Node, name: string, value: string, x: number, y: number,
    w: number, h: number, size: number, color: string): void {
    // Cache the lettering at double resolution for high-density phone displays.
    const node = part(root, name, x, y, w * 2, h * 2);
    node.setScale(.5, .5, 1);
    const label = node.addComponent(Label);
    label.overflow = Label.Overflow.SHRINK;
    label.horizontalAlign = Label.HorizontalAlign.CENTER;
    label.verticalAlign = Label.VerticalAlign.CENTER;
    label.fontSize = size * 2;
    label.lineHeight = h * 2;
    label.isBold = true;
    label.color = ink(color);
    if (language === 'en' && name === 'Name') {
        label.enableWrapText = false;
        label.lineHeight = label.fontSize + 2;
    }
    label.string = name === 'Name' ? value : t(value);
}

export function servingTile(app: LabApp, parent: Node, item: Item, x: number, y: number,
    displaySide: number, cue: string, state?: string, game = app.session): Node {
    const ready = game.available(item);
    const side = displaySide * 2;
    const root = part(parent, (state ? 'UI12 ' + state + ' ' : 'FoodTile ') + item.instanceId, x, y, side, side);
    root.setScale(.5, .5, 1);
    const paint = root.addComponent(Graphics);
    // Leave a light mount around the photograph so overlapping cards stay legible.
    slab(paint, 0, 3, side, side, 9, '#502B1A');
    slab(paint, 0, 0, side, side-1, 9, cue ? palette.cinnabar : '#C79863');
    slab(paint, 1.7, 1.7, side-3.4, side-4.6, 8, ready ? palette.porcelain : '#E2C6A7');
    const cfg = app.config.item(item.configId);
    const name = tileCaption(cfg.name, side < 124 ? 10 : 12);
    const caption = name.includes('\n') ? Math.min(side * .48, name.split('\n').length === 3 ? 56 : 45) : 28;
    const art = part(root, 'Artwork', 6, 6, side-12, side-caption-10).addComponent(Sprite);
    art.sizeMode = Sprite.SizeMode.CUSTOM;
    art.color = ready ? Color.WHITE : ink('#D2B7A2');
    new View(app.kit, root).food('Artwork', app.config.itemArt(cfg.id), cfg.iconKey);
    if (ready && app.kit.motion && item.blockedBy.includes(app.animateItem)) {
        const reveal = art.node.addComponent(UIOpacity);
        reveal.opacity = 160;
        tween(reveal).to(.29, { opacity: 255 }, { easing: 'sineOut' }).start();
    }
    textOn(root, 'Name', name, 4, side-caption-3, side-8, caption, 20, palette.text);
    if (!ready) {
        const shade = part(root, 'Shade', 0, 0, side, side);
        slab(shade.addComponent(Graphics), 0, 0, side, side, 9, '#4E281D62');
    }
    const tagWidth = language === 'en' && state ? Math.min(side - 10, 10 * t(state).length + 10) : 36;
    if (state) {
        const tag = part(root, 'StateBacking', 5, 6, tagWidth, 22);
        slab(tag.addComponent(Graphics), 0, 0, tagWidth, 22, 5, state === '冰封' ? '#376C82' : '#546044');
        textOn(root, 'State', state, 5, 6, tagWidth, 22, 18, '#FFFFFF');
    }
    if (cue) {
        const sealWidth = Math.min(side - 10, language === 'en' ? t(cue).length * 10 + 12 : cue.length * 17 + 10);
        const sealY = state && sealWidth + tagWidth + 15 > side ? 30 : 5;
        const seal = part(root, 'Seal', side-sealWidth-5, sealY, sealWidth, 23);
        slab(seal.addComponent(Graphics), 0, 0, sealWidth, 23, 5, palette.vermilion);
        textOn(root, 'Cue', cue, side-sealWidth-5, sealY, sealWidth, 23, 18, '#FFF8D9');
    }
    const light = part(root, 'Accent', 0, 0, side, side);
    const rim = light.addComponent(Graphics);
    rim.strokeColor = ink('#E76A2C'); rim.lineWidth = 4;
    rim.roundRect(2,-side+2,side-4,side-4,8); rim.stroke();
    light.active = !!cue;
    if (cue && app.kit.motion) {
        const fade = light.addComponent(UIOpacity);
        const pulse = tween(fade).to(.8,{opacity:135},{easing:'sineInOut'}).to(.8,{opacity:255},{easing:'sineInOut'}).union().repeatForever().start();
        root.once(Node.EventType.NODE_DESTROYED, () => pulse.stop());
    }
    return root;
}

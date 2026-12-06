import { Color, Graphics, Label, Node, Sprite, tween, UIOpacity, UITransform, Vec3 } from 'cc';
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
    label.string = value;
}

export function servingTile(app: LabApp, parent: Node, item: Item, x: number, y: number,
    displaySide: number, cue: string, state?: string): Node {
    const ready = app.session.available(item);
    const side = displaySide * 2;
    const root = part(parent, (state ? 'UI12 ' + state + ' ' : 'FoodTile ') + item.instanceId, x, y, side, side);
    root.setScale(.5, .5, 1);
    const paint = root.addComponent(Graphics);
    // Leave a light mount around the photograph so overlapping cards stay legible.
    slab(paint, 0, 3, side, side, 9, '#502B1A');
    slab(paint, 0, 0, side, side-1, 9, cue ? palette.cinnabar : '#C79863');
    slab(paint, 1.7, 1.7, side-3.4, side-4.6, 8, ready ? palette.porcelain : '#E2C6A7');
    const art = part(root, 'Artwork', 6, 6, side-12, side-38).addComponent(Sprite);
    art.sizeMode = Sprite.SizeMode.CUSTOM;
    const cfg = app.config.item(item.configId);
    art.color = ready ? Color.WHITE : ink('#D2B7A2');
    new View(app.kit, root).food('Artwork', app.config.itemArt(cfg.id), cfg.iconKey);
    if (ready && app.kit.motion && item.blockedBy.includes(app.animateItem)) {
        const rest = art.node.position.clone();
        art.node.setPosition(rest.x, rest.y - 5, rest.z);
        tween(art.node).to(.16, { position: new Vec3(rest.x, rest.y + 2, rest.z) }, { easing: 'sineOut' })
            .to(.13, { position: rest }, { easing: 'sineInOut' }).start();
    }
    textOn(root, 'Name', cfg.name, 4, side-31, side-8, 28, 20, palette.text);
    if (!ready) {
        const shade = part(root, 'Shade', 0, 0, side, side);
        slab(shade.addComponent(Graphics), 0, 0, side, side, 9, '#4E281D62');
    }
    if (state) {
        const tag = part(root, 'StateBacking', 5, 6, 36, 20);
        slab(tag.addComponent(Graphics), 0, 0, 36, 20, 5, state === '冰封' ? '#376C82' : '#546044');
        textOn(root, 'State', state, 5, 6, 36, 20, 15, '#FFFFFF');
    }
    if (cue) {
        const sealWidth = cue.length * 16 + 10;
        const seal = part(root, 'Seal', side-sealWidth-5, 5, sealWidth, 23);
        slab(seal.addComponent(Graphics), 0, 0, sealWidth, 23, 5, palette.vermilion);
        textOn(root, 'Cue', cue, side-sealWidth-5, 5, sealWidth, 23, 16, '#FFF8D9');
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

import { Color, Graphics, Label, Node, Sprite, tween, UIOpacity, UITransform, Vec3 } from 'cc';
import type { Item } from '../domain/Recipes';
import type { LabApp } from './LabApp';
import { View } from './Kit';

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

function oval(g: Graphics, x: number, y: number, rx: number, ry: number, color: string): void {
    g.fillColor = ink(color);
    g.ellipse(x, -y, rx, ry);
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
    // The dark foot, honey-gold lip and ivory glaze stay legible against the jade board.
    slab(paint, 0, 4, side, side, 13, '#75644A');
    slab(paint, 0, 0, side, side-1, 13, cue ? '#BB6325' : '#A48E64');
    slab(paint, 1.7, 1.7, side-3.4, side-4.6, 12, ready ? '#FFF9E8' : '#CEC8B9');
    const band = 28, foodArea = side - band - 3;
    const cy = foodArea / 2 + 2, cx = side / 2;
    const radius = Math.min(side * .44, foodArea * .53);
    oval(paint, cx+1, cy+2, radius+3, radius*.90+2, '#D8C39D');
    oval(paint, cx, cy, radius+3, radius*.90+2, '#759F91');
    oval(paint, cx, cy, radius+1.6, radius*.90+.8, '#F4F5E7');
    oval(paint, cx, cy, radius-2, radius*.90-2, '#D6E4D7');
    oval(paint, cx, cy+.5, radius-4, radius*.90-3, '#FCF9EC');
    const food = radius * 2.05;
    const art = part(root, 'Artwork', cx-food/2, cy-food/2, food, food).addComponent(Sprite);
    art.sizeMode = Sprite.SizeMode.CUSTOM;
    const cfg = app.config.item(item.configId);
    art.color = ready ? Color.WHITE : ink('#BBB4A6');
    new View(app.kit, root).image('Artwork', app.config.itemArt(cfg.id), cfg.iconKey);
    if (ready && app.kit.motion && item.blockedBy.includes(app.animateItem)) {
        const rest = art.node.position.clone();
        art.node.setPosition(rest.x, rest.y - 5, rest.z);
        tween(art.node).to(.16, { position: new Vec3(rest.x, rest.y + 2, rest.z) }, { easing: 'sineOut' })
            .to(.13, { position: rest }, { easing: 'sineInOut' }).start();
    }
    const titleW = Math.min(side-42, Math.max(65, cfg.name.length*20+11));
    const titleX = (side-titleW)/2;
    slab(paint, titleX, side-29, titleW, 25, 8, ready ? '#285B50' : '#615B51');
    textOn(root, 'Name', cfg.name, titleX+3, side-29, titleW-6, 25, 20, '#FFF7DC');
    if (!ready) {
        const shade = part(root, 'Shade', 0, 0, side, side);
        slab(shade.addComponent(Graphics), 0, 0, side, side, 13, '#333B3940');
    }
    if (state) {
        slab(paint, 5, 6, 36, 20, 5, state === '冰封' ? '#376C82' : '#795939');
        textOn(root, 'State', state, 5, 6, 36, 20, 15, '#FFFFFF');
    }
    if (cue) {
        const sealWidth = cue.length * 16 + 10;
        const seal = part(root, 'Seal', side-sealWidth-5, 5, sealWidth, 23);
        slab(seal.addComponent(Graphics), 0, 0, sealWidth, 23, 7, '#A23F25');
        textOn(root, 'Cue', cue, side-sealWidth-5, 5, sealWidth, 23, 16, '#FFF8D9');
    }
    const light = part(root, 'Accent', 0, 0, side, side);
    const rim = light.addComponent(Graphics);
    rim.strokeColor = ink('#F1A126'); rim.lineWidth = 4;
    rim.roundRect(3,-side+3,side-6,side-6,11); rim.stroke();
    rim.strokeColor = ink('#FFF1AE'); rim.lineWidth = 1.4;
    rim.roundRect(5,-side+5,side-10,side-10,9); rim.stroke();
    for (const [sx, sy, r] of [[12,15,6],[20,9,3],[side-13,side-29,4]]) {
        rim.fillColor = ink('#FFD45D');
        rim.moveTo(sx,-sy+r); rim.lineTo(sx+r*.32,-sy+r*.30); rim.lineTo(sx+r,-sy);
        rim.lineTo(sx+r*.32,-sy-r*.30); rim.lineTo(sx,-sy-r); rim.lineTo(sx-r*.32,-sy-r*.30);
        rim.lineTo(sx-r,-sy); rim.lineTo(sx-r*.32,-sy+r*.30); rim.close(); rim.fill();
    }
    light.active = !!cue;
    if (cue && app.kit.motion) {
        const fade = light.addComponent(UIOpacity);
        const pulse = tween(fade).to(.8,{opacity:135},{easing:'sineInOut'}).to(.8,{opacity:255},{easing:'sineInOut'}).union().repeatForever().start();
        root.once(Node.EventType.NODE_DESTROYED, () => pulse.stop());
    }
    return root;
}

import { Color, Graphics, Node, tween, UIOpacity, UITransform, Vec3 } from 'cc';
import { longPressMs } from './LongPress';

export type TutorialGesture = 'tap' | 'hold' | 'swipe';
const outline = new Color(87, 47, 27), amber = new Color(255, 192, 59), ivory = new Color(255, 250, 229);
const clamp = (n: number) => Math.max(0, Math.min(1, n));

function child(parent: Node, name: string): Node {
    const node = new Node(name);
    node.layer = parent.layer;
    parent.addChild(node);
    node.addComponent(UITransform).setContentSize(0, 0);
    return node;
}

function drawHand(hand: Node): void {
    // The tip at (0, 0) is the point of contact, including while the hand is scaled.
    const g = hand.addComponent(Graphics);
    g.fillColor = ivory;
    g.strokeColor = outline;
    g.lineWidth = 2;
    g.moveTo(-2, -2);
    g.bezierCurveTo(-4, 2, 1, 5, 4, 1);
    g.lineTo(11, -9);
    g.bezierCurveTo(11, -5, 16, -5, 18, -10);
    g.bezierCurveTo(19, -7, 23, -8, 25, -13);
    g.bezierCurveTo(28, -11, 32, -15, 32, -19);
    g.bezierCurveTo(33, -24, 31, -29, 28, -33);
    g.lineTo(15, -36);
    g.bezierCurveTo(10, -34, 7, -30, 4, -27);
    g.lineTo(-3, -20);
    g.bezierCurveTo(-6, -16, -2, -13, 1, -15);
    g.lineTo(7, -19);
    g.close(); g.fill(); g.stroke();
    g.fillColor = amber;
    g.moveTo(13, -34); g.lineTo(29, -30); g.lineTo(31, -36); g.lineTo(15, -40);
    g.close(); g.fill(); g.stroke();
}

export function showGesture(layer: Node, targets: readonly Node[], kind: TutorialGesture, motion: boolean): void {
    const local = layer.getComponent(UITransform);
    const center = (node: Node) => {
        const box = node.getComponent(UITransform);
        return local.convertToNodeSpaceAR(box.convertToWorldSpaceAR(new Vec3(
            (.5 - box.anchorX) * box.width, (.5 - box.anchorY) * box.height)));
    };
    const points = targets.map(center);
    const cue = child(layer, 'Gesture-' + kind);
    const ink = cue.addComponent(Graphics);
    const hand = child(cue, 'Hand');
    drawHand(hand);
    const opacity = hand.addComponent(UIOpacity);
    const start = points[0], end = points[points.length - 1];
    const duration = kind === 'swipe' ? 2.3 : kind === 'hold' ? 1.65 : 1.35;
    function frame(t: number): void {
        ink.clear();
        const press = .18, lift = kind === 'hold' ? press + longPressMs / 1000 / duration : .50;
        const travel = kind === 'swipe' ? clamp((t - press) / .57) * (points.length - 1) : 0;
        const i = Math.floor(travel), a = points[i], b = points[Math.min(i + 1, points.length - 1)];
        const x = a.x + (b.x - a.x) * (travel - i), y = a.y + (b.y - a.y) * (travel - i);
        if (kind === 'swipe') {
            for (const [width, color] of [[5, outline], [2.5, ivory]] as const) {
                ink.lineWidth = width; ink.strokeColor = color;
                ink.moveTo(start.x, start.y);
                for (const p of points.slice(1)) ink.lineTo(p.x, p.y);
                ink.lineTo(end.x - 7, end.y + 5); ink.moveTo(end.x, end.y); ink.lineTo(end.x - 7, end.y - 5);
                ink.stroke();
            }
            ink.strokeColor = amber; ink.lineWidth = 4;
            ink.moveTo(start.x, start.y);
            for (let p = 1; p <= i; p++) ink.lineTo(points[p].x, points[p].y);
            ink.lineTo(x, y); ink.stroke();
        }
        const release = kind === 'swipe' ? .80 : lift + .12;
        const raised = t < press ? 1 - t / press : clamp((t - release) / .14);
        const progress = clamp((t - press) / (lift - press));
        const radius = kind === 'tap' ? 6 + progress * 9 : 12;
        ink.lineWidth = 3;
        ink.strokeColor = outline; ink.circle(x, y, radius); ink.stroke();
        ink.lineWidth = 2;
        ink.strokeColor = ivory; ink.circle(x, y, radius); ink.stroke();
        if (kind === 'hold' && progress > 0) {
            ink.lineWidth = 4; ink.strokeColor = amber;
            ink.arc(x, y, radius, Math.PI / 2, Math.PI / 2 - progress * Math.PI * 2, false);
            ink.stroke();
        }
        opacity.opacity = Math.round(255 * (1 - clamp((t - .83) / .12)));
        hand.setPosition(x + raised * 5, y + raised * 8);
        const scale = .84 + .16 * raised;
        hand.setScale(scale, scale, 1);
    }
    frame(motion ? 0 : kind === 'hold' ? .40 : .18);
    if (!motion) return;
    const clock = { t: 0 };
    const demo = tween(clock).to(duration, { t: 1 }, { onUpdate: () => frame(clock.t) })
        .set({ t: 0 }).union().repeatForever().start();
    cue.once(Node.EventType.NODE_DESTROYED, () => demo.stop());
}

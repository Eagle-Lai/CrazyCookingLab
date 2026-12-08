import { EventTouch, Node, UITransform, Vec2 } from 'cc';
import type { Game } from '../domain/Game';
import type { Item } from '../domain/Recipes';
import { cancelLongPress, startLongPress } from './LongPress';

export function bindPrepGesture(host: Node, g: Game, surface: { node: Node; item: Item; choose: () => void }[],
    inspect: (id: string) => void, stroke: (ids: string[], revision: number, invalid: boolean) => void): void {
    // The board owns the gesture. A drag remains captured when it crosses tile boundaries.
    let path: typeof surface = [],
        revision = 0,
        moved = false,
        pointer = -1,
        invalid = false,
        hovered: Item | undefined;
    let origin = new Vec2();
    const hit = (e: EventTouch) => {
        const point = e.getLocation();
        for (let i = surface.length - 1; i >= 0; i--)
            if (surface[i].node.getComponent(UITransform).hitTest(point, e.windowId)) return surface[i];
        return undefined;
    };
    const accents = new Map<Node, boolean>();
    const append = (e: EventTouch) => {
        const entry = hit(e);
        if (!entry || entry.item === hovered) return;
        hovered = entry.item;
        // Crossing the exposed edge of a covered tile on the way to its top card is a gap in the stroke.
        if (path.length && !g.available(entry.item)) return;
        if (path.includes(entry) || path.length >= g.config.number('maxRecipeInputs')) {
            invalid = true;
            return;
        }
        path.push(entry);
        const accent = entry.node.getChildByName('Accent');
        accents.set(accent, accent.active);
        accent.active = true;
    };
    const clear = () => {
        cancelLongPress(host);
        for (const [node, active] of accents) node.active = active;
        accents.clear();
        path = [];
        pointer = -1;
        hovered = undefined;
    };
    host.on(Node.EventType.TOUCH_START, (e: EventTouch) => {
        if (pointer !== -1) return;
        pointer = e.getID();
        origin = e.getUILocation();
        revision = g.data.revision;
        moved = false;
        invalid = false;
        append(e);
        if (path.length) {
            const id = path[0].item.instanceId;
            startLongPress(host, () => {
                clear();
                if (g.data.revision === revision) inspect(id);
            }, clear);
        }
    });
    host.on(Node.EventType.TOUCH_MOVE, (e: EventTouch) => {
        if (pointer !== e.getID()) return;
        if (Vec2.distance(origin, e.getUILocation()) > 14) {
            cancelLongPress(host);
            moved = true;
            append(e);
        }
    });
    host.on(Node.EventType.TOUCH_CANCEL, (e: EventTouch) => {
        if (pointer === e.getID()) clear();
    });
    host.on(Node.EventType.TOUCH_END, (e: EventTouch) => {
        if (pointer !== e.getID()) return;
        if (Vec2.distance(origin, e.getUILocation()) > 14) moved = true;
        if (moved) append(e);
        const chosen = path.slice();
        clear();
        if (!chosen.length) return;
        if (!moved) {
            chosen[0].choose();
            return;
        }
        if (!g.config.enabled('prepSwipeEnabled')) return;
        const ids = chosen.map((entry) => entry.item.instanceId);
        stroke(ids, revision, invalid);
    });
}

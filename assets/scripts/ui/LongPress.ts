import { isValid, Node } from 'cc';

export const longPressMs = 430;
const pending = new Map<Node, { timer: ReturnType<typeof setTimeout>; abandon: () => void }>();

export function cancelLongPress(node: Node): void {
    const press = pending.get(node);
    if (press) clearTimeout(press.timer);
    pending.delete(node);
}

export function cancelAllLongPresses(): void {
    for (const [node, press] of pending) {
        cancelLongPress(node);
        press.abandon();
    }
}

export function startLongPress(node: Node, fire: () => void, abandon: () => void): void {
    cancelLongPress(node);
    const timer = setTimeout(() => {
        pending.delete(node);
        if (isValid(node, true) && node.activeInHierarchy) fire();
    }, longPressMs);
    pending.set(node, { timer, abandon });
}

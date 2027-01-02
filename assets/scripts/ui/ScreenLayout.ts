import { Node, screen, UITransform, view } from 'cc';
import { language } from './Language';

const width = 375;
const designHeight = 812;
const headerInset = 29;
const footerInset = 18;
const contentHeight = designHeight - headerInset - footerInset;

export function fitViewport(root: Node): number {
    const size = screen.windowSize;
    const worldWidth = size.width / view.getScaleX();
    const worldHeight = size.height / view.getScaleY();
    if (!(worldWidth > 0 && worldHeight > 0)) return designHeight;
    const scale = size.width < size.height ? worldWidth / width : worldHeight / designHeight;
    root.setScale(scale, scale, 1);
    root.setPosition(-width * scale / 2, worldHeight / 2, 0);
    root.getComponent(UITransform).setContentSize(width, worldHeight / scale);
    return worldHeight / scale;
}

const flexibleList: Record<string, string> = {
    UI04: 'Levels', UI25: 'Levels', UI16: 'Goals', UI19: 'Slots', UI20: 'Slots',
};

// Page content is authored between y=29 and y=794. Keep controls proportional
// on compact phones, while letting the board and scroll views use extra height.
export class ScreenLayout {
    private readonly scale: number;
    private readonly spare: number;
    private readonly top: number;
    private readonly bottom: number;

    constructor(readonly height: number, top: number, bottom: number, page: string) {
        this.top = Math.max(headerInset, top);
        this.bottom = Math.max(footerInset, bottom);
        const available = Math.max(1, height - this.top - this.bottom);
        // 英文订单的目标分行显示，短屏需要给棋盘保留更多纵向空间。
        const minimum = page === 'UI07' && language === 'en' ? 710 :
            page === 'UI07' || page === 'UI04' || page === 'UI25' ? 640 :
            flexibleList[page] ? 690 : contentHeight;
        this.scale = Math.min(1, available / minimum);
        this.spare = available / this.scale - contentHeight;
    }

    prepare(root: Node): void {
        const list = flexibleList[root.name] && root.getChildByName(flexibleList[root.name]);
        if (list) {
            for (const node of [list, list.getChildByName('Viewport')]) {
                node.getComponent(UITransform).height += this.spare;
            }
        }
        if (root.name === 'UI07') {
            const tray = root.getChildByName('Tray');
            tray.setPosition(tray.position.x, tray.position.y - this.spare);
        }
    }

    place(root: Node): void {
        root.getComponent(UITransform).setContentSize(width, this.height);
        const sheet = root.getChildByName('Sheet');
        if (sheet) {
            const scrim = root.getChildByName('Scrim');
            scrim.setPosition(0, 0);
            scrim.getComponent(UITransform).setContentSize(width, this.height);
            const box = sheet.getComponent(UITransform);
            const available = Math.max(1, this.height - this.top - this.bottom);
            const s = Math.min(1, available / box.height);
            const centered = root.name === 'UI15' || root.name === 'UI23';
            const y = centered ? this.top + (available - box.height * s) / 2 :
                this.height - this.bottom - box.height * s;
            sheet.setScale(s, s, 1);
            sheet.setPosition((width - box.width * s) / 2, -y);
            return;
        }
        for (const node of root.children) {
            const y = -node.position.y;
            const box = node.getComponent(UITransform);
            if (node.name === 'MenuHeader' || node.name === 'ServingHeader') {
                box.height = this.top + (box.height - headerInset) * this.scale;
                continue;
            }
            const rule = node.name === 'MenuHeaderRule' || node.name === 'ServingHeaderRule';
            const offset = this.offset(root.name, node.name, y);
            const x = rule ? 0 : width / 2 + (node.position.x - width / 2) * this.scale;
            node.setPosition(x, -this.top - (y - headerInset + offset) * this.scale, node.position.z);
            node.setScale(node.scale.x * (rule ? 1 : this.scale), node.scale.y * this.scale, node.scale.z);
        }
    }

    private offset(page: string, name: string, y: number): number {
        if (page === 'UI07') {
            // Recipe buttons have already been docked to the resized tray by renderGame.
            return ['Undo', 'Remove', 'Shuffle', 'Expand', 'More', 'ToolTutorialHelp'].includes(name) ? this.spare : 0;
        }
        if (flexibleList[page]) {
            return ['Enter', 'Discoveries', 'Next', 'Levels', 'Replay'].includes(name) && name !== flexibleList[page]
                ? this.spare : 0;
        }
        if (page === 'UI22' && ['Practice', 'Coach'].includes(name)) return this.spare / 2;
        if (y < 80) return 0;
        if (y >= 735) return this.spare;
        if (page === 'UI03') {
            const fraction: Record<string, number> = { Campaign: 0.25, Local: 0.5, Dark: 0.75 };
            return this.spare * (fraction[name] ?? 0);
        }
        return this.spare / 2;
    }
}

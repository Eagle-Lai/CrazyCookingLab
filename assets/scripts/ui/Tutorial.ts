import { Node, UITransform } from 'cc';
import type { LabApp } from './LabApp';
import { palette } from './Kit';

export const stoveKey = 'tutorial/stove';
export function openTutorial(app: LabApp): void { app.go('UI22', stoveKey); }

export function tutorialEntry(app: LabApp, parent: Node, x = 316, y = 29, caption = '？', name = 'TutorialHelp'): void {
    const v = app.kit.mount('LabButton', parent, x, y);
    const width = caption === '？' ? 44 : 108;
    v.root.name = name;
    v.root.getComponent(UITransform).width = width;
    v.at('Caption').getComponent(UITransform).width = width - 6;
    v.button('', () => openTutorial(app), caption, width === 44 ? palette.honey : palette.cinnabar);
}

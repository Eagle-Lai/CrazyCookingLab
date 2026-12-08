import { BlockInputEvents, Color, EditBox, Graphics, Label, Node, ScrollView, UITransform, Vec2, Vec3, Widget } from 'cc';
import type { LabApp, Route } from './LabApp';
import { palette } from './Kit';
import { bindNavigation, fitFrontPage, renderPage } from './Pages';
import { renderGame } from './GameView';
import { renderSheet } from './Sheets';
import { bindPrepGesture } from './PrepGesture';
import { showGesture } from './TutorialGesture';
import { PracticeCourse } from './PracticeTopics';
import { courses } from './TutorialContent';

type Visit = { current: PracticeCourse; other?: PracticeCourse };
const visits = new WeakMap<Route, Visit>();
export function finishedCourse(route: Route): boolean {
    const run = visits.get(route)?.current;
    return !!run && run.index === run.length;
}

function courseControls(app: LabApp, visit: Visit): void {
    const v = app.screen, route = app.page;
    const exit = v.at('Return');
    exit.setPosition(277, exit.position.y, 0);
    exit.getComponent(UITransform).width = 82;
    v.at('Return/Caption').getComponent(UITransform).width = 76;
    v.button('Return', () => app.back(), '退出教学', palette.paper);
    for (const [mode, caption, x] of [['core', '核心教程', 16], ['detailed', '详细教程', 146]] as const) {
        const button = app.kit.mount('LabButton', v.root, x, 742);
        button.root.name = mode === 'core' ? 'CoreCourse' : 'DetailedCourse';
        button.root.getComponent(UITransform).setContentSize(124, 49);
        button.at('Caption').getComponent(UITransform).setContentSize(118, 49);
        const selected = mode === visit.current.mode;
        button.button('', () => {
            if (app.page !== route || mode === visit.current.mode) return;
            const next = visit.other ?? new PracticeCourse(app, mode);
            visit.other = visit.current;
            visit.current = next;
            app.render();
        }, caption + ' · ' + courses[mode].length + ' 步', selected ? palette.cinnabar : palette.honey);
    }
}

function part(parent: Node, name: string, x: number, y: number, width: number, height: number): Node {
    const node = new Node(name);
    node.layer = parent.layer;
    parent.addChild(node);
    node.setPosition(x, -y);
    const box = node.addComponent(UITransform);
    box.setAnchorPoint(0, 1);
    box.setContentSize(width, height);
    return node;
}

function label(parent: Node, name: string, text: string, x: number, y: number, w: number, h: number,
    size: number, bold = false): Label {
    const node = part(parent, name, x, y, w * 2, h * 2);
    node.setScale(.5, .5, 1);
    const value = node.addComponent(Label);
    value.fontSize = size * 2;
    value.lineHeight = (size + 5) * 2;
    value.isBold = bold;
    value.overflow = Label.Overflow.SHRINK;
    value.horizontalAlign = Label.HorizontalAlign.LEFT;
    value.verticalAlign = Label.VerticalAlign.CENTER;
    value.color = new Color().fromHEX(palette.text);
    value.string = text;
    return value;
}

function paper(parent: Node, name: string, x: number, y: number, w: number, h: number): Node {
    const card = part(parent, name, x, y, w, h), g = card.addComponent(Graphics);
    g.fillColor = new Color().fromHEX('#FFF4D9');
    g.roundRect(0, -h, w, h, 10); g.fill();
    g.strokeColor = new Color().fromHEX('#B57836'); g.lineWidth = 2;
    g.roundRect(1, 1-h, w-2, h-2, 10); g.stroke();
    return card;
}


function rowText(node: Node, field: string): string {
    return node.getChildByName(field)?.getComponent(Label)?.string ?? '';
}
function targets(root: Node, run: PracticeCourse): Node[] {
    const focus = run.step.focus, at = focus.indexOf(':');
    if (at < 0) {
        let node = root;
        for (const name of focus.split('/')) node = name.startsWith('#') ? node.children[Number(name.slice(1))] : node.getChildByName(name);
        return [node];
    }
    const kind = focus.slice(0, at), value = focus.slice(at + 1);
    if (kind === 'tile' || kind === 'tiles' || kind === 'target') {
        const list = root.getChildByPath(kind === 'target' ? 'Sheet/Targets/Viewport/Content' : 'Board/Tiles');
        return value.split(' ').map(suffix => list.children.find(n => n.name.endsWith(' ' + run.id(suffix))));
    }
    if (kind === 'tool') {
        const row = root.getChildByPath('Sheet/Tools/Viewport/Content').children.find(n => rowText(n, 'Name').startsWith(run.config.tools.get(value).name + ' '));
        return [row?.getChildByName('Use')];
    }
    if (kind === 'dish') return [root.getChildByPath('SafeArea/Recipes/Viewport/Content').children
        .find(n => rowText(n, 'Name') === value)?.getChildByName('Details')];
    if (kind === 'level') return [root.getChildByPath('Levels/Viewport/Content').children.find(n => rowText(n, 'Index') === value)];
    const list = root.getChildByPath(run.step.page === 'UI16' ? 'Goals/Viewport/Content' : 'Slots/Viewport/Content');
    return [list.children.find(n => rowText(n, 'Title').startsWith(value))];
}

function bringIntoView(target: Node): void {
    for (let ancestor = target.parent; ancestor; ancestor = ancestor.parent) {
        const scroll = ancestor.getComponent(ScrollView);
        if (!scroll || !scroll.vertical) continue;
        const box = target.getComponent(UITransform), content = scroll.content.getComponent(UITransform);
        const point = content.convertToNodeSpaceAR(box.convertToWorldSpaceAR(new Vec3(0, -box.height / 2)));
        const height = ancestor.getComponent(UITransform).height;
        scroll.scrollToOffset(new Vec2(0, Math.max(0, Math.min(scroll.getMaxScrollOffset().y, -point.y - height / 2))), 0);
        break;
    }
}

function renderExample(app: LabApp, run: PracticeCourse, frame: Node): Node[] {
    // Production page renderers read the practice model. Only the coach receives player input.
    const route = run.route(), overlay = run.overlay();
    const demo: LabApp = Object.assign(Object.create(Object.getPrototypeOf(app)), {
        kit: app.kit, config: run.config, progress: run.progress, session: run.game,
        screen: app.kit.mount(route.id, frame, 0, 0), pages: [route], sheets: overlay ? [overlay] : [],
        chapter: 0, localChapter: 0, darkTab: 0, darkScroll: 0, bookDarkTab: 0, bookScroll: 0,
        bookSearch: '', bookCategory: '', bookCuisine: '', bookTier: '', bookRare: false, bookFiltersOpen: false,
        candidate: run.offer?.id, toolTarget: run.target, toolRevision: run.game.data.revision,
        feedback: '', animateItem: '', hintActive: false,
    });
    if (route.id === 'UI02' || route.id === 'UI18') {
        bindNavigation(demo);
        fitFrontPage(demo, 29, 18);
    }
    if (route.id === 'UI07') renderGame(demo);
    else renderPage(demo);
    if (overlay) renderSheet(demo, overlay, frame);
    for (const widget of frame.getComponentsInChildren(Widget)) widget.updateAlignment();
    const root = frame.children[frame.children.length - 1];
    const focus = targets(root, run);
    if (focus.some(n => !n?.activeInHierarchy)) throw Error('教学目标不可见 ' + run.step.page + ' ' + run.step.focus);
    bringIntoView(focus[0]);
    for (const input of frame.getComponentsInChildren(EditBox)) input.enabled = false;
    // Hide duplicate help affordances inside the miniature game. Exit belongs to the outer screen.
    for (const box of frame.getComponentsInChildren(UITransform)) {
        if (['TutorialHelp', 'ToolTutorialHelp', 'Help'].includes(box.node.name)) box.node.active = false;
    }
    frame.pauseSystemEvents(true);
    return focus;
}

function bounds(root: Node, target: Node) {
    const local = root.getComponent(UITransform), box = target.getComponent(UITransform);
    const points = [0, 1].flatMap(i => [0, 1].map(j => local.convertToNodeSpaceAR(box.convertToWorldSpaceAR(
        new Vec3((i - box.anchorX) * box.width, (j - box.anchorY) * box.height)))));
    return { left: Math.min(...points.map(p => p.x)), right: Math.max(...points.map(p => p.x)),
        top: Math.min(...points.map(p => -p.y)), bottom: Math.max(...points.map(p => -p.y)) };
}

export function renderCourse(app: LabApp): void {
    const route = app.page, v = app.screen;
    const visit = visits.get(route) ?? { current: new PracticeCourse(app, 'core') };
    visits.set(route, visit);
    const run = visit.current;
    v.show('Topics', false);
    v.text('Title', run.step.chapter);
    courseControls(app, visit);
    const frame = part(v.root, 'Practice', 34, 74, 375, 812);
    frame.setScale(.82, .82, 1);
    const nodes = renderExample(app, run, frame);
    const rects = nodes.map(n => bounds(v.root, n));
    const x = Math.max(1, Math.min(...rects.map(b => b.left)) - 3), y = Math.max(72, Math.min(...rects.map(b => b.top)) - 3);
    const right = Math.min(374, Math.max(...rects.map(b => b.right)) + 3), bottom = Math.min(736, Math.max(...rects.map(b => b.bottom)) + 3);
    const w = right - x, h = bottom - y;
    const coach = part(v.root, 'Coach', 0, 70, 375, 667);
    coach.addComponent(BlockInputEvents);
    const g = coach.addComponent(Graphics), top = y - 70;
    g.fillColor = new Color(38, 23, 13, app.settings.highContrast ? 155 : 94);
    for (const [l, t, width, height] of [[0, 0, 375, top], [0, top, x, h], [right, top, 375-right, h], [0, top+h, 375, 667-top-h]]) {
        if (width > 0 && height > 0) { g.rect(l, -t-height, width, height); g.fill(); }
    }
    g.lineWidth = 3; g.strokeColor = new Color(255, 202, 73);
    g.roundRect(x, -top-h, w, h, 6); g.stroke();
    const index = run.index;
    const advance = (ids?: string[], revision?: number) => {
        if (app.page !== route || visit.current !== run || index !== run.index || !run.advance(ids, revision)) return;
        app.play('tap');
        if (finishedCourse(route)) app.back(); else app.render();
    };
    const step = run.step;
    const hit = part(coach, 'Target', x, top, w, h);
    const cardH = step.observe ? 146 : 109;
    const cardY = top + h + 10 + cardH < 665 ? top + h + 10 : Math.max(2, top - cardH - 10);
    const card = paper(coach, 'Tip', Math.max(6, Math.min(69, x + w / 2 - 150)), cardY, 300, cardH);
    label(card, 'Step', '第 ' + (index + 1) + ' / ' + run.length + ' 步', 12, 4, 270, 18, 12, true);
    label(card, 'Instruction', step.title, 12, 23, 276, 25, 17, true);
    const description = label(card, 'Description', step.text, 12, 50, 276, 56, 14);
    const retry = () => { description.string = step.gesture === 'hold' ? '请按住高亮食材，保持到详情自动打开。' :
        '从高亮路线的一端按下，连续经过中间和另一端再松开；漏掉或重复经过时，请重新划。'; };
    if (step.observe) {
        const button = app.kit.mount('LabButton', card, 12, 102);
        button.root.name = 'Continue';
        button.root.getComponent(UITransform).setContentSize(276, 38);
        button.at('Caption').getComponent(UITransform).setContentSize(270, 38);
        button.button('', () => advance(), index === run.length - 1 ? '完成教学 · 返回原界面' : '看清了，继续', palette.cinnabar);
        showGesture(coach, [button.root], 'tap', app.kit.motion);
    } else {
        if (step.gesture === 'swipe') {
            const ids = step.focus.slice(6).split(' ').map(id => run.id(id));
            const surface = nodes.map((node, i) => ({ node, item: run.game.data.board.find(entry => entry.instanceId === ids[i]), choose: retry }));
            bindPrepGesture(hit, run.game, surface, retry, (path, rev, invalid) => {
                if (!invalid && path.length === ids.length) advance(path, rev); else retry();
            });
        } else if (step.gesture === 'hold') app.kit.tap(hit, retry, () => advance());
        else app.kit.tap(hit, () => advance());
        showGesture(coach, nodes, step.gesture ?? 'tap', app.kit.motion);
    }
}

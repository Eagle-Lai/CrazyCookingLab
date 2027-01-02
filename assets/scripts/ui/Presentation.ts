import { phrase } from './Language';
import { Label, UITransform } from 'cc';
import type { LabApp } from './LabApp';
export const categories = { NORMAL: '普通料理', ODD: '奇葩料理', DARK: '黑暗料理' };
export function drawFeedback(app: LabApp): void {
    if (!app.feedback || app.sheets.length) return;
    const event = app.craftFeedback,
        recipe = event && app.config.recipes.get(event.recipeId);
    const message = recipe ? phrase('{0} · +{1} 分 · 腾出 {2} 格', recipe.name, event.amount, event.released) : app.feedback;
    const hint = app.page.id === 'UI07' ? app.screen.at('BoardHint') : null;
    const view = app.kit.mount('UI27', app.screen.root, hint ? hint.position.x : 16,
        hint ? -hint.position.y : 680);
    if (hint) {
        hint.active = false;
        const bounds = hint.getComponent(UITransform);
        view.root.getComponent(UITransform).setContentSize(bounds.contentSize);
        const toast = view.at('Toast');
        toast.getComponent(UITransform).setContentSize(bounds.width - 16, bounds.height);
        toast.getComponent(Label).overflow = Label.Overflow.SHRINK;
    }
    const showArt = !!recipe && !hint;
    view.show('Artwork', showArt);
    view.show('Message', showArt);
    view.show('Toast', !showArt);
    if (showArt) {
        view.food('Artwork', app.config.itemArt(recipe.outputDishId), app.config.item(recipe.outputDishId).iconKey);
    }
    view.text(showArt ? 'Message' : 'Toast', message);
}

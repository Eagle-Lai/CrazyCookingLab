import { Label, UITransform } from 'cc';
import type { LabApp } from './LabApp';
export const categories = { NORMAL: '普通料理', ODD: '奇葩料理', DARK: '黑暗料理' };
export function drawFeedback(app: LabApp): void {
    if (!app.feedback || app.sheets.length) return;
    const event = app.craftFeedback,
        recipe = event && app.config.recipes.get(event.recipeId);
    const message = recipe ? recipe.name + ' · +' + event.amount + ' 分 · 腾出 ' + event.released + ' 格' : app.feedback;
    const hint = app.page.id === 'UI07' ? app.screen.at('BoardHint') : null;
    const view = app.kit.mount('UI27', app.kit.root, hint ? hint.position.x : 16,
        hint ? -hint.position.y : app.page.id === 'UI14' ? 204 : 680);
    if (hint) {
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
        view.image('Artwork', app.config.itemArt(recipe.outputDishId), app.config.item(recipe.outputDishId).iconKey);
    }
    view.text(showArt ? 'Message' : 'Toast', message);
}

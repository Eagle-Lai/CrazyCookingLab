import type { LabApp } from './LabApp';
export const categories = { NORMAL: '普通料理', ODD: '奇葩料理', DARK: '黑暗料理' };
export function drawFeedback(app: LabApp): void {
    if (!app.feedback || app.sheets.length) return;
    const view = app.kit.mount('UI27', app.kit.root, 16, ['UI07', 'UI14'].includes(app.page.id) ? 204 : 680);
    const event = app.craftFeedback,
        recipe = event && app.config.recipes.get(event.recipeId);
    view.show('Artwork', !!recipe);
    view.show('Message', !!recipe);
    view.show('Toast', !recipe);
    if (recipe) {
        view.image('Artwork', app.config.itemArt(recipe.outputDishId), app.config.item(recipe.outputDishId).iconKey);
        view.text('Message', recipe.name + ' · +' + event.amount + ' 分 · 腾出 ' + event.released + ' 格');
    } else view.text('Toast', app.feedback);
}

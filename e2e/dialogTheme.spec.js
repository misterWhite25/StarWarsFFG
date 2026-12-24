import {expect, test} from '@playwright/test';
import {openGame} from '../playwright/fixtures';

test('Native creation dialogs use the system palette in both themes', async ({page}) => {
  test.setTimeout(90_000);
  await page.addInitScript(() => localStorage.setItem('core.noCanvas', 'true'));
  await openGame(page);
  for (const kind of ['Actor', 'Item']) {
    await page.evaluate(kind => {
      foundry.nue.Tour.activeTour?.exit();
      const classes = kind === 'Actor' ? ['ffg-actor-create-dialog'] : [];
      void CONFIG[kind].documentClass.createDialog({}, {}, {classes});
    }, kind);
    const dialog = page.locator('.application.dialog').filter({has: page.locator('input[name=name]')}).last();
    await expect(dialog).toBeVisible();
    for (const theme of ['dark', 'light']) {
      await page.evaluate(theme => {
        document.body.classList.remove('theme-dark', 'theme-light');
        document.body.classList.add('theme-' + theme);
      }, theme);
      const dark = theme === 'dark';
      const field = dark ? 'rgb(23, 32, 42)' : 'rgb(255, 255, 255)';
      await expect(dialog.locator('.window-content')).toHaveCSS('background-color',
        dark ? 'rgb(27, 32, 40)' : 'rgb(228, 226, 216)');
      await expect(dialog.locator('input[name=name]')).toHaveCSS('background-color', field);
      await expect(dialog.locator('select[name=type]')).toHaveCSS('background-color', field);
      await expect(dialog.locator('.form-footer button')).toHaveCSS('font-family', /Arial/);
    }
    await dialog.locator('[data-action=close]').first().click();
    await expect(dialog).toHaveCount(0);
  }
});

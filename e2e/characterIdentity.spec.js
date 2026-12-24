import {expect, test} from '@playwright/test';
import {openGame} from '../playwright/fixtures';

test('Character identity stays compact and only allows removal in edit mode', async ({page}) => {
  test.setTimeout(90_000);
  await page.addInitScript(() => localStorage.setItem('core.noCanvas', 'true'));
  await openGame(page);
  const id = await page.evaluate(async () => (await Actor.create({
    name: 'Identity QA', type: 'character', flags: {[game.system.id]: {speciesWizardManaged: true}},
  }, {renderSheet: false})).id);
  try {
    await page.evaluate(async id => {
      const actor = game.actors.get(id);
      await actor.createEmbeddedDocuments('Item', [
        {type: 'species', name: 'Humain'}, {type: 'career', name: 'Technicien'},
        {type: 'specialization', name: 'As'},
      ]);
      await actor.sheet.render(true);
      foundry.nue.Tour.activeTour?.exit();
    }, id);
    const sheet = page.locator('.sheet.actor.character[id*="' + id + '"]');
    const header = sheet.locator('.ffg-identity-panel');
    const more = header.locator('.ffg-identity-specializations .ffg-identity-more');
    const toggle = sheet.locator('.ffg-edit-mode-toggle');
    const dialog = page.locator('.ffg-identity-dialog');
    await expect(header.locator('.item:visible')).toHaveCount(3);
    await expect(more).toBeHidden();
    const height = await header.evaluate(el => el.clientHeight);
    await page.evaluate(async id => {
      await game.actors.get(id).createEmbeddedDocuments('Item',
        ['Expert en gadgets', 'Mécanicien', 'Pilote', 'Technicien spécialisé en mécanique de précision']
          .map(name => ({type: 'specialization', name})));
    }, id);
    await expect(more).toBeVisible();
    await expect(header.locator('.item-delete')).toHaveCount(0);
    // Foundry may replace the sheet again after embedded items update.
    await expect.poll(() => header.evaluate(el => el.scrollHeight)).toBe(height);
    await expect.poll(() => header.locator('dd').evaluateAll(lists =>
      lists.length === 3 && lists.every(el => el.clientWidth > 0 && el.scrollWidth <= el.clientWidth))).toBe(true);
    await more.click();
    await expect(dialog.locator('.identity-open')).toHaveCount(5);
    await expect(dialog.locator('.identity-remove')).toHaveCount(0);
    await dialog.locator('.form-footer button').click();
    await toggle.click();
    await expect(header.locator('.item-delete')).toHaveCount(7);
    await expect(header.locator('.specialization-pill .item-delete').first()).toBeVisible();
    await more.click();
    await expect(dialog.locator('.identity-remove')).toHaveCount(5);
    await dialog.locator('li').filter({hasText: 'Pilote'}).locator('.identity-remove').click();
    await expect(header.locator('.specialization-pill')).toHaveCount(4);
    await toggle.click();
    await expect(header.locator('.item-delete')).toHaveCount(0);
  } finally {
    await page.evaluate(async id => {
      const actor = game.actors.get(id);
      await actor?.sheet.close({animate: false});
      await actor?.delete();
    }, id);
  }
});

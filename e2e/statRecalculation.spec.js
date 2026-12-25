import {expect, test} from '@playwright/test';
import {openGame} from '../playwright/fixtures';

test('Recalcul ponctuel des valeurs du personnage, sans cumul des effets', async ({page}) => {
  test.setTimeout(90_000);
  await page.addInitScript(() => {
    localStorage.setItem('core.noCanvas', 'true');
    localStorage.setItem('core.language', JSON.stringify('fr'));
  });
  await openGame(page);
  const pack = 'swffg-compendium-bilingual-steelers-core_rule.en-species';
  test.skip(!await page.evaluate(id => game.packs.has(id), pack), 'Requires the bilingual Core Rule species pack');
  const id = await page.evaluate(async () => (await Actor.create({
    name: 'Recalcul QA', type: 'character', flags: {[game.system.id]: {speciesWizardManaged: true}},
  }, {renderSheet: false})).id);
  try {
    await page.evaluate(async ({id, pack}) => {
      const actor = game.actors.get(id);
      const species = (await game.packs.get(pack).getDocuments()).find(item => ['Human', 'Humain'].includes(item.name));
      await actor.createEmbeddedDocuments('Item', [species.toObject(), {
        type: 'armour', name: 'Armure QA', system: {equippable: {equipped: true}, quantity: {value: 1},
          soak: {value: 2}, defence: {value: 1}},
      }]);
      await actor.update({
        'system.experience.total': 110, 'system.experience.available': 110,
        'system.stats.wounds.max': 4, 'system.stats.wounds.value': 3,
        'system.stats.strain.max': 1, 'system.stats.strain.value': 2,
        'system.stats.defence.ranged': 1, 'system.stats.defence.melee': 1,
        'system.stats.soak.value': 3, 'system.stats.encumbrance.max': 2,
      });
      await actor.sheet.render(true);
      foundry.nue.Tour.activeTour?.exit();
    }, {id, pack});
    const snapshot = () => page.evaluate(id => {
      const actor = game.actors.get(id);
      const {wounds, strain, soak, defence, encumbrance} = actor.system.stats;
      return {totals: [wounds.max, strain.max, soak.value, defence.melee, defence.ranged, encumbrance.max],
        damage: [wounds.value, strain.value], creation: actor.getFlag(game.system.id, 'automaticStats') ?? null};
    }, id);
    const sheet = page.locator('.sheet.actor.character[id*="' + id + '"]');
    const dialog = page.locator('.ffg-recalculate');
    const apply = dialog.locator('[data-action="apply"]');
    const open = async () => {
      await page.evaluate(() => foundry.nue.Tour.activeTour?.exit());
      // A document update may finish before Foundry replaces the sheet and its menu.
      await expect(dialog).toHaveCount(0);
      await expect(sheet.locator('[name="data.stats.soak.value"]').first()).toHaveValue(String((await snapshot()).totals[2]));
      await sheet.locator('[data-action="toggleControls"]').first().click();
      await page.getByText('Recalculer les valeurs', {exact: true}).first().click();
      await expect(dialog).toBeVisible();
    };
    const brawn = dialog.locator('dd[data-score="Brawn"]');
    const willpower = dialog.locator('dd[data-score="Willpower"]');
    const sources = dialog.locator('.score-source');
    const before = await snapshot();
    await open();
    await expect(brawn).toHaveText('2');
    await expect(willpower).toHaveText('2');
    await expect(sources).toHaveText(['Estimée', 'Estimée']);
    await expect(dialog).toContainText('la Vigueur s’ajoute au seuil de blessures');
    await expect(apply).toBeEnabled();
    await expect(dialog.locator('select, [role="combobox"], input:not([type="checkbox"])')).toHaveCount(0);
    await expect(dialog.locator('[data-stat="wounds"] td').nth(1)).toHaveText('12');
    await expect(dialog.locator('input:checked')).toHaveCount(6);
    await dialog.locator('[data-action="cancel"]').click();
    await expect(dialog).toHaveCount(0);
    expect(await snapshot()).toEqual(before);

    // Reconstruct a real XP purchase, including a legacy effect with no encumbrance change.
    const purchaseId = await page.evaluate(async id => {
      const actor = game.actors.get(id);
      const xp = await import(`/systems/${game.system.id}/modules/helpers/actor-xp-purchases.js`);
      return (await xp.purchaseRank(actor, xp.characteristicRankQuote(actor, 'Brawn'))).id;
    }, id);
    for (const legacy of [false, true]) {
      if (legacy) await page.evaluate(async ({id, purchaseId}) => {
        const effect = game.actors.get(id).effects.find(effect => effect.name === 'purchased-' + purchaseId);
        await effect.update({'system.changes': effect.toObject().system.changes.filter(c => c.key !== 'system.stats.encumbrance.max')});
      }, {id, purchaseId});
      await expect.poll(snapshot).toMatchObject({totals: [16, 13, 8, 2, 2, 10]});
      await open();
      await expect(brawn).toHaveText('3');
      await expect(willpower).toHaveText('2');
      await expect(dialog.locator('.stat-warning')).toHaveCount(0);
      await expect(dialog.locator('tbody tr td:nth-child(3)')).toHaveText(['13', '12', '5', '1', '1', '8']);
      await dialog.locator('[data-action="cancel"]').click();
      await expect(dialog).toHaveCount(0);
    }
    await page.evaluate(async ({id, purchaseId}) => {
      const xp = await import(`/systems/${game.system.id}/modules/helpers/actor-xp-purchases.js`);
      await xp.refundRankPurchase(game.actors.get(id), purchaseId);
    }, {id, purchaseId});
    await expect.poll(snapshot).toEqual(before);

    // Refuse to overwrite an edit made between preview and confirmation.
    await open();
    await expect(brawn).toHaveText('2');
    await page.evaluate(id => game.actors.get(id).update({'system.stats.wounds.max': 5}).then(() => true), id);
    await apply.click();
    await expect(dialog).toHaveCount(0);
    expect(await snapshot()).toEqual({...before, totals: [17, ...before.totals.slice(1)]});

    await open();
    await expect(brawn).toHaveText('2');
    await dialog.locator('[data-stat="soak"] input').uncheck();
    await apply.click();
    await expect.poll(snapshot).toMatchObject({totals: [12, 12, 7, 1, 1, 7], damage: [3, 2],
      creation: {creationBrawn: 2, creationWillpower: 2}});
    await open();
    await expect(sources).toHaveText(['Enregistrée', 'Enregistrée']);
    await expect(dialog.locator('input:checked')).toHaveCount(1);
    await apply.click();
    await expect.poll(snapshot).toMatchObject({totals: [12, 12, 4, 1, 1, 7], damage: [3, 2]});
    await open();
    await expect(apply).toBeDisabled();
    await expect(dialog).toContainText('Toutes les valeurs sont déjà à jour');
    await dialog.locator('[data-action="cancel"]').click();

    await page.evaluate(async id => {
      const actor = game.actors.get(id);
      await actor.items.find(item => item.type === 'armour').update({'system.equippable.equipped': false});
    }, id);
    await expect.poll(snapshot).toMatchObject({totals: [12, 12, 2, 0, 0, 7], damage: [3, 2]});

    const corner = key => sheet.locator('.characteristic-item[data-ability="' + key + '"] .ffg-starting-score');
    const toggle = sheet.locator('.ffg-edit-mode-toggle');
    await expect(sheet.locator('span.ffg-starting-score')).toHaveCount(2);
    await expect(corner('Brawn')).toHaveText('2');
    await corner('Brawn').hover();
    await expect(page.locator('#tooltip')).toContainText('seuil de blessures');
    await expect(corner('Willpower')).toHaveAttribute('data-tooltip', /seuil de stress/);
    await toggle.click();
    await expect(sheet.locator('select.ffg-starting-score')).toHaveCount(2);
    await corner('Brawn').selectOption('3');
    await expect.poll(snapshot).toMatchObject({creation: {creationBrawn: 3, creationWillpower: 2}});
    await corner('Willpower').selectOption('4');
    await expect.poll(snapshot).toMatchObject({creation: {creationBrawn: 3, creationWillpower: 4}});
    await toggle.click();
    await expect(corner('Brawn')).toHaveText('3');
    await expect(corner('Willpower')).toHaveText('4');
    await expect(sheet.locator('[name="data.characteristics.Brawn.value"]')).toHaveValue('2');
    await expect(sheet.locator('[name="data.characteristics.Willpower.value"]')).toHaveValue('2');
    await expect.poll(snapshot).toMatchObject({totals: [12, 12, 2, 0, 0, 7], damage: [3, 2]});
    await open();
    await expect(brawn).toHaveText('3');
    await expect(willpower).toHaveText('4');
    await apply.click();
    await expect.poll(snapshot).toMatchObject({totals: [13, 14, 2, 0, 0, 7], damage: [3, 2]});
  } finally {
    await page.evaluate(async id => {
      const actor = game.actors.get(id);
      await actor?.sheet.close({animate: false});
      await actor?.delete();
    }, id);
  }
});

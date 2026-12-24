import {expect, test} from '@playwright/test';
import {openGame} from '../playwright/fixtures';

test('Stripped Down updates the weapon and carried load until removed', async ({page}) => {
  await page.addInitScript(() => localStorage.setItem('core.noCanvas', 'true'));
  await openGame(page);
  const pack = 'swffg-compendium-bilingual-steelers-equipment.en-items';
  test.skip(!await page.evaluate(id => game.packs.has(id), pack), 'Requires the bilingual equipment pack');
  const results = await page.evaluate(async id => {
    const {installEquipmentKit} = await import(`/systems/${game.system.id}/modules/helpers/kit-workshop.js`);
    const kit = await game.packs.get(id).getDocument('378d8455fdb09af1');
    const actor = await Actor.create({type: 'character', name: 'Stripped Down QA'}, {renderSheet: false});
    try {
      const [weapon] = await actor.createEmbeddedDocuments('Item', [{
        name: 'Test blaster', type: 'weapon',
        system: {hardpoints: {value: 4}, encumbrance: {value: 4}, quantity: {value: 1}},
      }]);
      const snapshot = () => [weapon.toObject().system.encumbrance.value, weapon.system.encumbrance.adjusted,
        actor.system.stats.encumbrance.value, weapon.system.hardpoints.current];
      const before = snapshot();
      await installEquipmentKit(weapon, kit, null, true);
      const installed = snapshot();
      await weapon.update({name: 'Renamed blaster'});
      const recalculated = snapshot();
      await weapon.update({'system.encumbrance.value': 1});
      const minimum = snapshot();
      await weapon.update({'system.encumbrance.value': 4, 'system.itemattachment': []});
      return {before, installed, recalculated, minimum, removed: snapshot()};
    } finally {
      await actor.delete();
    }
  }, pack);
  expect(results.before).toEqual([4, 4, 4, 4]);
  expect(results.installed).toEqual([4, 3, 3, 1]);
  expect(results.recalculated).toEqual(results.installed);
  expect(results.minimum).toEqual([1, 1, 1, 1]);
  expect(results.removed).toEqual(results.before);
});

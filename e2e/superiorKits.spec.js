import {expect, test} from '@playwright/test';
import {openGame} from '../playwright/fixtures';

test('installed Superior kits affect rolls and worn armour exactly once', async ({page}) => {
  test.setTimeout(90_000);
  await openGame(page);
  const pack = 'swffg-compendium-bilingual-steelers-equipment.en-items';
  test.skip(!await page.evaluate(id => game.packs.has(id), pack), 'Requires the bilingual equipment pack');
  const results = await page.evaluate(async id => {
    const {installEquipmentKit, installationPlan} = await import(`/systems/${game.system.id}/modules/helpers/kit-workshop.js`);
    const {default: Dice} = await import(`/systems/${game.system.id}/modules/helpers/dice-helpers.js`);
    const actor = await Actor.create({type: 'character', name: 'Workshop QA'}, {renderSheet: false});
    try {
      await actor.sheet.render(true);
      await actor.sheet.sheetoptions.toggleEditMode();
      const notice = actor.sheet.element.querySelector('.ffg-edit-mode-notice');
      const visible = Boolean(notice?.offsetHeight && notice.textContent.trim());
      await actor.sheet.sheetoptions.toggleEditMode();
      const hidden = !actor.sheet.element.querySelector('.ffg-edit-mode-notice');
      const items = await actor.createEmbeddedDocuments('Item', ['armour', 'weapon'].map(type => ({
        type, name: type, system: {hardpoints: {value: 2}, quantity: {value: 1}, equippable: {equipped: true},
          encumbrance: {value: 5}, ...(type === 'armour' ? {soak: {value: 2}} : {damage: {value: 5}})},
      })));
      // A bulk create can return embedded documents in a different order.
      const armour = items.find(item => item.type === 'armour');
      const weapon = items.find(item => item.type === 'weapon');
      const waitForSoak = async expected => {
        for (let i = 0; i < 80 && actor.system.stats.soak.value !== expected; i++) {
          await new Promise(resolve => setTimeout(resolve, 50));
        }
      };
      const snapshot = async () => [armour.system.soak.adjusted, armour.system.encumbrance.adjusted,
        actor.system.stats.soak.value, weapon.system.damage.adjusted, (await Dice.getModifiers({}, weapon)).advantage,
        armour.system.hardpoints.current, weapon.system.hardpoints.current];
      await waitForSoak(2);
      const before = await snapshot();
      const reasons = [];
      for (const [target, key] of [[armour, '7eea731693ca63d9'], [weapon, '8ae12b0ab043c096']]) {
        const kit = (await game.packs.get(id).getDocument(key)).toObject();
        await installEquipmentKit(target, kit, null, false);
        reasons.push(installationPlan(target, kit).reason);
      }
      const installed = await snapshot();
      await armour.update({'system.equippable.equipped': false});
      await waitForSoak(0);
      const unequipped = actor.system.stats.soak.value;
      await armour.update({'system.equippable.equipped': true});
      await waitForSoak(3);
      const worn = await snapshot();
      await actor.updateEmbeddedDocuments('Item', [armour, weapon].map(item => ({_id: item.id, 'system.itemattachment': []})));
      return {visible, hidden, before, installed, unequipped, worn, reasons, removed: await snapshot()};
    } finally {
      await actor.delete();
    }
  }, pack);
  expect(results.visible && results.hidden).toBe(true);
  expect(results.before).toEqual([2, 5, 2, 5, 0, 2, 2]);
  expect(results.installed).toEqual([3, 4, 3, 6, 1, 1, 1]);
  expect(results.reasons).toEqual(['AlreadySuperior', 'AlreadySuperior']);
  expect(results.unequipped).toBe(0);
  expect(results.worn).toEqual(results.installed);
  expect(results.removed).toEqual(results.before);
});

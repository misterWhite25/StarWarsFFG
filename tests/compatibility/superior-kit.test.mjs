import {test} from 'node:test';
import assert from 'node:assert/strict';
import {superiorKitBonus, applySuperiorKit} from '../../modules/helpers/superior-kit.mjs';

const kit = key => ({flags: {'swffg-compendium-bilingual': {key}}, system: {itemmodifier: []}});
const equipment = (type, key) => ({type, system: {itemattachment: [kit(key)], itemmodifier: [],
  adjusteditemmodifier: [], damage: {adjusted: 4}, soak: {adjusted: 2}, encumbrance: {adjusted: 0}}});

test('installed Superior kits apply once without changing stored attachments or consuming extra slots', () => {
  globalThis.game = {i18n: {localize: key => key}};
  try {
    const weapon = equipment('weapon', 'attachment.swc');
    weapon.system.itemattachment.push(kit('attachment.swc'));
    const before = structuredClone(weapon.system.itemattachment);
    applySuperiorKit(weapon);
    assert.equal(weapon.system.damage.adjusted, 5);
    assert.equal(weapon.system.adjusteditemmodifier.length, 1);
    assert.equal(superiorKitBonus(weapon).advantage, true);
    assert.deepEqual(weapon.system.itemattachment, before);
    weapon.system.itemattachment = [];
    assert.equal(superiorKitBonus(weapon), undefined);
    const armour = equipment('armour', 'attachment.sacust');
    applySuperiorKit(armour);
    assert.equal(armour.system.soak.adjusted, 3);
    assert.equal(armour.system.encumbrance.adjusted, 0);
    assert.equal(superiorKitBonus(equipment('armour', 'attachment.swc')), undefined);
  } finally { delete globalThis.game; }
});

test('existing qualities and intrinsic modifiers do not stack with the corresponding kit bonuses', () => {
  const weapon = equipment('weapon', 'attachment.swc');
  weapon.system.itemmodifier.push({name: 'Bonne Qualité', system: {attributes: {
    a: {modtype: 'Weapon Stat', mod: 'damage'}, b: {modtype: 'Result Modifiers', mod: 'Add Advantage'},
  }}});
  applySuperiorKit(weapon);
  assert.equal(weapon.system.damage.adjusted, 4);
  assert.equal(superiorKitBonus(weapon).advantage, false);
  const armour = equipment('armour', 'attachment.sacust');
  armour.system.itemattachment[0].system.attributes = {a: {modtype: 'Armor Stat', mod: 'soak'}};
  assert.equal(superiorKitBonus(armour).soak, false);
  assert.equal(superiorKitBonus(armour).encumbrance, true);
});

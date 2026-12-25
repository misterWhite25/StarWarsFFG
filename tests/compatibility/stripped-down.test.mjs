import { SYSTEM_ID } from "../../modules/system-id.mjs";
import test from 'node:test';
import assert from 'node:assert/strict';
import {applyStrippedDown, kitDescription} from '../../modules/helpers/equipment-kits.mjs';

const uuid = 'Compendium.swffg-compendium-bilingual-steelers-equipment.en-items.Item.378d8455fdb09af1';
const kit = {flags: {[SYSTEM_ID]: {ffgimportid: 'BILINGUAL:attachment.stripdown'}}};
function weight(adjusted, itemattachment, type = 'weapon') {
  const item = {type, system: {itemattachment, encumbrance: {adjusted}}};
  applyStrippedDown(item);
  return item.system.encumbrance.adjusted;
}

test('Stripped Down uses the adjusted value and stable identity, with a floor of one', () => {
  assert.equal(weight(5, [kit]), 4);
  assert.equal(weight(2, [{_stats: {compendiumSource: uuid}}]), 1);
  assert.equal(weight(1, [kit]), 1);
  assert.equal(weight(0, [kit]), 1);
  assert.equal(weight(5, [{name: 'Allègement'}]), 5);
  assert.equal(weight(5, [kit], 'armour'), 5);
  assert.equal(weight(5, []), 5);
});

test('Stripped Down does not double a previous manual adjustment or a duplicated kit', () => {
  const prior = {...kit, system: {attributes: {a: {modtype: 'Weapon Stat', mod: 'encumbrance', value: '-1'}}}};
  assert.equal(weight(3, [prior]), 3);
  assert.equal(weight(1, [prior]), 1);
  assert.equal(weight(4, [kit, kit]), 3);
});

test('Stripped Down clarifies the manual notice for this kit only and preserves notes', () => {
  globalThis.game = {i18n: {localize: key => key}};
  try {
    const original = '<p>Effets à appliquer manuellement. Notes.</p>';
    const shown = '<p>SWFFG.KitWorkshop.StrippedDown Notes.</p>';
    assert.equal(kitDescription(kit, original), shown);
    assert.equal(kitDescription({}, original, uuid), shown);
    assert.equal(kitDescription(kit, shown), shown);
    assert.equal(kitDescription({}, original), original);
  } finally { delete globalThis.game; }
});

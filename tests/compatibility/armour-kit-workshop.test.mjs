import { SYSTEM_ID } from "../../modules/system-id.mjs";
import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import {loadSystemModule} from '../load-system-module.mjs';

const attachment = (type, slots = 1, name = type) => ({
  type: 'itemattachment', name, effects: [{name: 'Included effect'}],
  system: {type, hardpoints: {value: slots}, itemmodifier: [{system: {active: true}}]},
});

async function fixture() {
  let seq = 0;
  const randomID = () => 'id' + ++seq;
  const ctx = vm.createContext({structuredClone, foundry: {
    appv1: {sheets: {ItemSheet: class {}}},
    utils: {randomID, duplicate: value => structuredClone(value.toObject?.() ?? value)},
    documents: {async modifyBatch(operations) {
      for (const op of operations) {
        if (op.parent.rejectStockUpdate) throw Error('rejected stock update');
        for (const update of op.updates ?? []) op.parent.items.get(update._id).system.quantity.value = update['system.quantity.value'];
        for (const id of op.ids ?? []) op.parent.items.delete(id);
      }
    }},
  }});
  const itemHelpers = {default: {uniqueAttrs: async item => item, syncAEStatus: async () => {}}};
  const logic = (await loadSystemModule('helpers/kit-workshop.js', ctx, {'helpers/item-helpers.js': itemHelpers})).namespace;
  const {ItemSheetFFG} = (await loadSystemModule('items/item-sheet-ffg.js', ctx, {
    'helpers/characteristic-increase.js': {default: {}}, 'applications/legacy-dialog-v2.js': {LegacyDialogV2: class {}},
    'importer/import-helpers.js': {default: {}}, 'popout-editor.js': {default: class {}},
    'helpers/modifiers.js': {default: {}}, 'helpers/item-helpers.js': itemHelpers,
    'helpers/dice-helpers.js': {default: {}}, 'helpers/embeddeditem-helpers.js': {default: {}},
    'helpers/actor-helpers.js': {default: {}, xpLogSpend() {}, xpLogEarn() {}}, 'items/item-ffg-options.js': {default: {}},
    'items/item-editor.js': {forcePowerEditor() {}, itemEditor() {}},
  })).namespace;
  function sheet(capacity, type = 'armour') {
    const data = {itemattachment: []};
    const effects = new Map();
    const target = {type, uuid: 'Item.' + randomID(), documentName: 'Item', isOwner: true, effects,
      _source: {system: data}, system: {itemattachment: [], hardpoints: {current: capacity}},
      async update(changes) {
        assert.ok(Object.hasOwn(changes, 'system.itemattachment'));
        data.itemattachment = structuredClone(changes['system.itemattachment']);
        this.system.itemattachment = structuredClone(data.itemattachment);
        this.system.hardpoints.current = capacity - data.itemattachment.reduce((sum, kit) => sum + kit.system.hardpoints.value, 0);
      },
      async createEmbeddedDocuments(_type, entries) {
        return entries.map(entry => {const e = {...entry, id: randomID()}; effects.set(e.id, e); return e;});
      },
      async deleteEmbeddedDocuments(_type, ids) {for (const id of ids) effects.delete(id);},
    };
    return Object.assign(Object.create(ItemSheetFFG.prototype), {item: target, object: target, isEditable: true});
  }
  return {logic, sheet, ctx};
}

test('armour accepts armour and true universal kits, including free kits at zero capacity', async () => {
  const {logic, sheet} = await fixture();
  const armour = sheet(0).item;
  const accepts = (target, type) => logic.kitTypeMatches(target, attachment(type));
  for (const [type, accepted] of Object.entries({armour: true, all: true, weapon: false, mount: false, gear: false})) {
    assert.equal(accepts(armour, type), accepted);
  }
  for (const target of ['weapon', 'shipweapon']) {
    assert.equal(accepts(sheet(2, target).item, 'weapon'), true);
    assert.equal(accepts(sheet(2, target).item, 'armour'), false);
  }
  assert.equal(logic.installationPlan(armour, attachment('armour', 0)).reason, null);
  assert.equal(logic.installationPlan(armour, attachment('armour', 1)).reason, 'NotEnoughSlots');
  for (const [id, key] of [['a2a47cdecbb60284', 'training-emitter'], ['f172854a2fcb527a', 'ilum']]) {
    const kit = attachment('all', 0);
    const sourceUuid = 'Compendium.' + logic.MARKET_MODULE + '.en-items.Item.' + id;
    assert.equal(logic.installationPlan(armour, kit, {sourceUuid}).reason, 'Incompatible');
    assert.equal(logic.kitTypeMatches(armour, kit, 'Compendium.other.items.Item.' + id), true);
    kit.flags = {[SYSTEM_ID]: {ffgimportid: 'BILINGUAL:attachment.' + key}};
    assert.equal(logic.kitTypeMatches(armour, kit), false);
  }
});

test('Superior kits consume one slot, bypass manual review and refuse duplicate purchases', async () => {
  const {logic, sheet} = await fixture();
  for (const [type, key] of [['armour', 'attachment.sacust'], ['weapon', 'attachment.swc']]) {
    const target = sheet(2, type).item;
    const kit = attachment(type);
    kit.flags = {[SYSTEM_ID]: {ffgimportid: 'BILINGUAL:' + key}};
    assert.equal(logic.installationPlan(target, kit).requiresReview, false);
    await logic.installEquipmentKit(target, kit, null, false);
    assert.equal(logic.remainingSlots(target), 1);
    await assert.rejects(logic.installEquipmentKit(target, kit, null, false), /AlreadySuperior/);
    assert.equal(logic.remainingSlots(target), 1);
    target.system.itemattachment = [];
    target.system.itemmodifier = [{name: 'Superior'}];
    assert.equal(logic.installationPlan(target, kit).reason, 'AlreadySuperior');
  }
});

test('native install saves the attachment, transfers its effects, leaves optional mods inactive and rechecks capacity', async () => {
  const {logic, sheet, ctx} = await fixture();
  const target = sheet(1);
  const kit = attachment('armour');
  const results = await Promise.allSettled([logic.installEquipmentKit(target.item, kit, null, true), logic.installEquipmentKit(target.item, kit, null, true)]);
  assert.deepEqual(results.map(r => r.status), ['fulfilled', 'rejected']);
  assert.match(results[1].reason.message, /NotEnoughSlots/);
  assert.equal(logic.remainingSlots(target.item), 0);
  assert.equal(target.item._source.system.itemattachment[0].system.itemmodifier[0].system.active, false);
  assert.equal(kit.system.itemmodifier[0].system.active, true);
  assert.equal(target.item.effects.size, 1);
  const manual = sheet(1);
  ctx.fromUuid = async () => kit;
  await manual._onDropItem({dataTransfer: {getData: () => JSON.stringify({type: 'Item', uuid: 'Item.one'})}});
  assert.equal(manual.item._source.system.itemattachment[0].system.itemmodifier[0].system.active, true);
});

test('one held attachment cannot be consumed by two windows and a rejected stock update only undoes its own changes', async () => {
  const {logic, sheet} = await fixture();
  const actor = {isOwner: true, documentName: 'Actor', items: new Map()};
  const original = attachment('armour', 1, 'Modified kit');
  const stock = {...original, parent: actor, id: 'one', uuid: 'Actor.owner.Item.one',
    _stats: {compendiumSource: 'Item.catalogue'}, toObject: () => original};
  actor.items.set(stock.id, stock);
  const targets = [sheet(2), sheet(2)];
  const result = await Promise.allSettled(targets.map(s => logic.installEquipmentKit(s.item, attachment('weapon'), stock, true, 'Item.catalogue')));
  assert.deepEqual(result.map(r => r.status), ['fulfilled', 'rejected']);
  assert.match(result[1].reason.message, /StockMissing/);
  assert.equal(targets[0].item.system.itemattachment[0].name, 'Modified kit');
  assert.equal(targets[1].item.system.itemattachment.length, 0);
  assert.equal(actor.items.size, 0);

  const cargo = {type: 'gear', parent: actor, id: 'cargo', uuid: 'Actor.owner.Item.cargo',
    flags: {[SYSTEM_ID]: {workshopCargo: {kit: attachment('armour'), sourceUuid: 'Item.removed'}}}};
  actor.items.set(cargo.id, cargo);
  actor.rejectStockUpdate = true;
  const target = targets[0];
  const prior = structuredClone(target.item.system.itemattachment);
  const existingIds = [...target.item.effects.keys()];
  await assert.rejects(logic.installEquipmentKit(target.item, null, cargo, true, 'Item.removed'), /rejected stock update/);
  assert.deepEqual(target.item.system.itemattachment, prior);
  assert.deepEqual([...target.item.effects.keys()], existingIds);
  assert.equal(actor.items.size, 1);
  actor.rejectStockUpdate = false;
  await logic.installEquipmentKit(target.item, null, cargo, true, 'Item.removed');
  assert.equal(logic.remainingSlots(target.item), 0);
  assert.equal(actor.items.size, 0);
});

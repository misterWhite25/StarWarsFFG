import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import {loadSystemModule} from '../load-system-module.mjs';

const packId = 'swffg-compendium-bilingual-steelers-equipment.en-items';
const armour = {documentName: 'Item', type: 'armour'};
const weapon = {documentName: 'Item', type: 'weapon'};
const vehicle = {documentName: 'Actor'};
const kit = {_id: 'armour-kit', name: 'Armour kit', type: 'itemattachment',
  system: {type: 'armour', hardpoints: {value: 1}}};
const gun = {_id: 'vessel-gun', name: 'Vessel gun', type: 'shipweapon',
  system: {qualities: {Linked: 2}, itemmodifier: [{name: 'Linked'}]}};

async function fixture() {
  const calls = [];
  const handlers = new Map();
  const user = {id: 'player'};
  let inventory = [kit, gun, {_id: 'gun', type: 'weapon'}];
  let read = rows => rows;
  const pack = {
    collection: packId, documentName: 'Item', visible: true,
    indexFields: new Set(['_id', 'name', 'type']),
    index: new Map(inventory.map(row => [row._id, {_id: row._id, type: row.type}])),
    documentClass: {database: {async get(cls, operation, requester) {
      calls.push(operation);
      assert.equal(cls, pack.documentClass);
      assert.equal(requester, user);
      const query = operation.query;
      const types = query.type__in ?? [query.type];
      return read(inventory.filter(row => types.includes(row.type)).map(row => structuredClone(row)));
    }}},
    async getIndex() { return inventory; },
  };
  const extra = {...pack, collection: 'world.extra', index: new Map([[kit._id, kit]]), async getIndex() { return [kit]; }};
  const packs = [extra, pack];
  const context = vm.createContext({game: {packs, user, modules: new Map()},
    Hooks: {on(event, callback) { handlers.set(event, callback); }}});
  const logic = (await loadSystemModule('helpers/kit-workshop-catalogue.js', context)).namespace;
  return {logic, pack, extra, calls, handlers, setInventory: next => { inventory = next; },
    setReader: next => { read = next; }};
}

test('official Equipment uses scoped index queries, while other packs and the native index keep their normal behaviour', async () => {
  const {logic, pack, calls, extra} = await fixture();
  const originalIndex = [...pack.index.entries()];
  const [personal, otherPersonal, ship] = await Promise.all([
    logic.loadKitCatalogue(armour), logic.loadKitCatalogue(weapon), logic.loadKitCatalogue(vehicle),
  ]);
  assert.equal(calls.length, 2);
  assert.equal(personal.indexed[0].pack, extra);
  assert.equal(personal.indexed[1].pack, pack);
  assert.deepEqual(personal.indexed[1].index, [kit]);
  assert.equal(personal.indexed[1].index, otherPersonal.indexed[1].index);
  assert.deepEqual(ship.indexed[0].index, [gun]);
  assert.equal(calls[0].index, true);
  assert.equal(calls[0].pack, packId);
  assert.equal(calls[0].query.type, 'itemattachment');
  assert.ok(calls[0].indexFields.includes('system.hardpoints.value'));
  assert.ok(calls[0].indexFields.includes('system.type'));
  assert.deepEqual([...calls[1].query.type__in], ['shipattachment', 'shipweapon']);
  assert.ok(calls[1].indexFields.includes('system.qualities.Linked'));
  assert.ok(calls[1].indexFields.includes('system.itemmodifier'));
  assert.deepEqual([...pack.index.entries()], originalIndex);
  pack.visible = false;
  assert.equal((await logic.loadKitCatalogue(vehicle)).indexed.length, 0);
});

test('a change to Equipment invalidates even a request in flight', async () => {
  const {logic, pack, calls, handlers, setInventory, setReader} = await fixture();
  const gate = Promise.withResolvers();
  setReader(async rows => { await gate.promise; return rows; });
  const first = logic.loadKitCatalogue(armour);
  await Promise.resolve();
  assert.equal(calls.length, 1);
  const updated = {...kit, name: 'Updated kit', system: {...kit.system, hardpoints: {value: 3}}};
  setInventory([updated]);
  handlers.get('updateCompendium')(pack);
  setReader(rows => rows);
  gate.resolve();
  assert.deepEqual((await first).indexed[1].index, [updated]);
  assert.equal(calls.length, 2);
  assert.deepEqual((await logic.loadKitCatalogue(armour)).indexed[1].index, [updated]);
  assert.equal(calls.length, 2);
});

test('a rejected scoped read falls back to the full live index and leaves the scoped request retryable', async () => {
  const {logic, calls, setReader} = await fixture();
  setReader(() => { throw Error('Index not available'); });
  const fallback = (await logic.loadKitCatalogue(armour)).indexed[1].index;
  assert.equal(fallback.length, 3);
  assert.equal(calls.length, 1);
  setReader(rows => rows);
  assert.deepEqual((await logic.loadKitCatalogue(armour)).indexed[1].index, [kit]);
  assert.equal(calls.length, 2);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import {loadSystemModule} from '../load-system-module.mjs';

async function fixture({veto, fail, token = false} = {}) {
  const itemData = {
    _id: 'gear', name: 'Scanner', type: 'gear', system: {quantity: {value: 5}},
    flags: {custom: {preserve: true}}, effects: [{_id: 'effect'}],
  };
  const makeActor = (id, uuid) => ({id, uuid, isOwner: true, items: new Map()});
  const destination = makeActor('world', 'Actor.world');
  const source = token ? makeActor('world', 'Scene.other.Token.token.Actor.world')
    : makeActor('source', 'Actor.source');
  const item = {...itemData, id: 'gear', uuid: source.uuid + '.Item.gear', toObject: () => structuredClone(itemData)};
  source.items.set(item.id, item);
  const scene = {tokens: new Map([['token', {actor: source}]])};
  let requests = 0;
  const context = vm.createContext({
    game: {
      actors: new Map([[destination.id, destination], ...(!token ? [[source.id, source]] : [])]),
      scenes: Object.assign(new Map([['other', scene]]), {current: {tokens: new Map()}}),
      i18n: {localize: key => key},
    },
    foundry: {
      utils: {randomID: () => 'new'},
      documents: {async modifyBatch(operations) {
        const prepared = [];
        for (const op of operations) {
          if (veto === op.action) op[op.action === 'create' ? 'data' : 'ids'] = [];
          prepared.push(op);
        }
        requests++;
        if (fail) throw Error('Storage refused the batch');
        for (const op of prepared) {
          if (op.action === 'create') {
            assert.equal(op.keepId, true);
            assert.equal(op.keepEmbeddedIds, true);
            for (const data of op.data) op.parent.items.set(data._id, data);
          } else {
            for (const id of op.ids) op.parent.items.delete(id);
          }
        }
      }},
    },
  });
  const {transferInventoryEquipment} = (await loadSystemModule('helpers/inventory-possessions.js', context)).namespace;
  const args = {actorId: source.id, data: {_id: item.id, name: 'Old name'}};
  if (token) Object.assign(args, {tokenId: 'token', sceneId: 'other'});
  const move = () => transferInventoryEquipment({actor: destination, isEditable: true}, args);
  return {source, destination, move, item, itemData, requestCount: () => requests};
}

test('moving an item uses the current source, including effects and quantity, across sheets', async () => {
  for (const token of [false, true]) {
    const {source, destination, move, item, itemData, requestCount} = await fixture({token});
    assert.equal(await move(), true);
    assert.deepEqual(destination.items.get('new'), {...itemData, _id: 'new'});
    assert.equal(source.items.has(item.id), false);
    assert.equal(requestCount(), 1);
  }
});

test('a veto of either write leaves both inventories intact', async () => {
  for (const veto of ['create', 'delete']) {
    const {source, destination, move, item, requestCount} = await fixture({veto});
    await assert.rejects(move(), /TransferNotSaved/);
    assert.equal(source.items.get(item.id), item);
    assert.equal(destination.items.size, 0);
    assert.equal(requestCount(), 0);
  }
});

test('storage failure preserves the original and a removed source cannot be copied from stale drag data', async () => {
  const {source, destination, move, item, requestCount} = await fixture({fail: true});
  await assert.rejects(move(), /Storage refused/);
  assert.equal(source.items.get(item.id), item);
  assert.equal(destination.items.size, 0);
  source.items.delete(item.id);
  await assert.rejects(move(), /ItemMissing/);
  assert.equal(requestCount(), 1);
});

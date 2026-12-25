import { SYSTEM_ID } from "../../modules/system-id.mjs";
import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import {loadSystemModule} from '../load-system-module.mjs';

const sourceId = 'Item.kit';
const stockId = 'Actor.shared.Item.stock';
const userIds = ['First', 'Second', 'GM'];
const skillSheet = {stats: {customizationHardPoints: {value: 3}}};

async function fixture({quantity = 1, duplicate = false, gm = true, equipment = false} = {}) {
  const identities = new Map(userIds.map(id => [id, {id, isGM: id === 'GM', active: id !== 'GM' || gm}]));
  const clients = new Map();
  const writes = [];
  let seq = 0;
  const records = [];
  const randomID = () => String(++seq).padStart(16, '0');

  for (const id of userIds) {
    const user = identities.get(id);
    const listeners = new Map();
    const actors = new Map();
    const source = equipment
      ? {uuid: sourceId, name: 'Fitting', type: 'itemattachment', system: {type: 'armour', hardpoints: {value: 1}}, effects: []}
      : {uuid: sourceId, name: 'Kit', type: 'shipattachment', system: {hardpoints: {value: 1}}, effects: []};
    const owner = (document, owners) => Object.assign(document, {
      testUserPermission(candidate) { return candidate.isGM || owners.includes(candidate.id); },
      isOwner: user.isGM || owners.includes(user.id),
    });
    for (const name of ['First', 'Second', 'shared']) {
      const ownedBy = name === 'shared' ? ['First', 'Second'] : [name];
      const actor = owner({uuid: 'Actor.' + name, id: name, documentName: 'Actor', type: 'vehicle',
        system: structuredClone(skillSheet), items: new Map()}, ownedBy);
      actors.set(actor.uuid, actor);
      if (equipment && name !== 'shared') {
        const armour = owner({uuid: actor.uuid + '.Item.armour', parent: actor, id: 'armour',
          documentName: 'Item', type: 'armour', system: {hardpoints: {current: 1}, itemattachment: []}}, ownedBy);
        actor.items.set(armour.id, armour);
      }
    }
    const carrier = actors.get('Actor.shared');
    carrier.items.set('stock', {
      id: 'stock', uuid: stockId, name: source.name, documentName: 'Item', type: 'gear',
      parent: carrier, system: {quantity: {value: quantity}},
      flags: {[SYSTEM_ID]: {workshopCargo: {kit: source, sourceUuid: sourceId}}},
    });

    const socket = {
      connected: true,
      on(event, handler) { listeners.set(event, handler); },
      emit(event, message, {recipients}) {
        records.push({sender: id, message, recipients});
        for (const recipient of recipients) {
          const deliver = () => clients.get(recipient).listeners.get(event)(structuredClone(message), id);
          queueMicrotask(deliver);
          if (duplicate && message.action === 'install') queueMicrotask(deliver);
        }
      },
    };
    const game = {
      user, users: Object.assign(new Map(identities), {
        activeGM: gm ? identities.get('GM') : null,
        getDesignatedUser: match => [...identities.values()].find(match),
      }),
      time: {serverTime: 0}, socket,
      i18n: {localize: key => key},
    };
    const fromUuidSync = uuid => {
      if (actors.has(uuid)) return actors.get(uuid);
      const parts = uuid.split('.Item.');
      return actors.get(parts[0])?.items.get(parts[1]);
    };
    const context = vm.createContext({game, fromUuidSync, setTimeout, clearTimeout, structuredClone, console,
      foundry: {utils: {randomID}, documents: {async modifyBatch(operations) {
        const batch = [...operations];
        await Promise.resolve();
        for (const op of batch) {
          writes.push([id, op.action]);
          for (const client of clients.values()) {
            const parent = client.actors.get(op.parent.uuid);
            for (const data of op.data ?? []) parent.items.set(data._id, {...data, id: data._id});
            for (const update of op.updates ?? []) {
              const item = parent.items.get(update._id);
              item.system.quantity.value = update['system.quantity.value'];
            }
            for (const itemId of op.ids ?? []) parent.items.delete(itemId);
          }
        }
      }}},
    });
    const mocks = {'helpers/item-attachments.js': {
      async applyItemAttachment(target, kit, {installation}) {
        writes.push([id, 'attach']);
        for (const client of clients.values()) {
          client.actors.get(target.parent.uuid).items.get(target.id).system.itemattachment.push({id: installation.id, name: kit.name});
        }
      },
    }};
    const module = (await loadSystemModule('helpers/kit-workshop-stock.mjs', context, mocks)).namespace;
    module.registerKitStockRequests();
    clients.set(id, {module, actors, listeners, socket});
  }

  function install(id, name = id, options = {}) {
    const client = clients.get(id);
    const actor = client.actors.get('Actor.' + name);
    const target = equipment ? actor.items.get('armour') : actor;
    const stock = client.actors.get('Actor.shared').items.get('stock');
    return client.module.requestStockInstallation(target, stock, {sourceUuid: sourceId, reviewed: true, ...options});
  }
  return {install, clients, writes, records};
}

test('two player clients cannot both mount the last kit in their shared stock', async () => {
  const {install, clients, writes} = await fixture();
  const results = await Promise.allSettled([install('First'), install('Second')]);
  assert.deepEqual(results.map(result => result.status), ['fulfilled', 'rejected']);
  assert.match(results[1].reason.message, /StockMissing/);
  const state = clients.get('GM').actors;
  assert.equal(state.get('Actor.First').items.size, 1);
  assert.equal(state.get('Actor.Second').items.size, 0);
  assert.equal(state.get('Actor.shared').items.has('stock'), false);
  assert.deepEqual(writes, [['GM', 'create'], ['GM', 'delete']]);
});

test('two clients consume two units and a duplicated socket delivery is processed only once', async () => {
  const {install, clients, writes, records} = await fixture({quantity: 2, duplicate: true});
  await Promise.all([install('First'), install('Second')]);
  for (const {actors} of clients.values()) {
    assert.equal(actors.get('Actor.First').items.size, 1);
    assert.equal(actors.get('Actor.Second').items.size, 1);
    assert.equal(actors.get('Actor.shared').items.has('stock'), false);
  }
  assert.deepEqual(writes, [['GM', 'create'], ['GM', 'update'], ['GM', 'create'], ['GM', 'delete']]);
  assert.equal(records.filter(row => row.message.action === 'result' && row.message.ok).length, 4);
});

test('stock from the same pile can only be fitted to one armour when one unit remains', async () => {
  const {install, clients, writes} = await fixture({equipment: true});
  const result = await Promise.allSettled([install('First'), install('Second')]);
  assert.equal(result.filter(entry => entry.status === 'fulfilled').length, 1);
  assert.equal(result.filter(entry => entry.status === 'rejected').length, 1);
  const {actors} = clients.get('GM');
  assert.equal(actors.get('Actor.First').items.get('armour').system.itemattachment.length, 1);
  assert.equal(actors.get('Actor.Second').items.get('armour').system.itemattachment.length, 0);
  assert.deepEqual(writes, [['GM', 'attach'], ['GM', 'delete']]);
});

test('the active GM and a player use the same queue for stocked installations', async () => {
  const {install, clients, writes} = await fixture();
  const result = await Promise.allSettled([install('GM', 'First'), install('Second')]);
  assert.deepEqual(result.map(entry => entry.status), ['fulfilled', 'rejected']);
  assert.match(result[1].reason.message, /StockMissing/);
  const state = clients.get('GM').actors;
  assert.equal(state.get('Actor.First').items.size, 1);
  assert.equal(state.get('Actor.Second').items.size, 0);
  assert.deepEqual(writes, [['GM', 'create'], ['GM', 'delete']]);
});

test('the authority enforces player ownership and checks the current kit reference', async () => {
  const {install, writes} = await fixture();
  await assert.rejects(install('First', 'Second'), /Forbidden/);
  await assert.rejects(install('First', 'First', {sourceUuid: 'Item.other'}), /StockMissing/);
  assert.deepEqual(writes, []);
});

test('without a GM, the designated stock owner cannot write on another player’s sheet', async () => {
  const {install, writes} = await fixture({gm: false, quantity: 2});
  await assert.rejects(install('Second'), /StockGMRequired/);
  await install('First');
  assert.deepEqual(writes, [['First', 'create'], ['First', 'update']]);
});

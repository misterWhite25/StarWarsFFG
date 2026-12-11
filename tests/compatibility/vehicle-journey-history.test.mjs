import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {loadSystemModule} from '../load-system-module.mjs';

function voyage(shipUuid, id) {
  return {ffg: {success: 1}, data: {flags: {'swffg-compendium-bilingual-steelers-core_rule': {
    voyage: {id, shipUuid, from: 'Bespin', to: 'Hoth', baseHours: 2},
  }}}};
}

test('vehicle logbooks scan ordinary chat once and follow message edits, creation and deletion', async () => {
  let ordinaryReads = 0;
  const hooks = new Map();
  const messages = Array.from({length: 100}, () => ({get rolls() { ordinaryReads++; return []; }}));
  const first = {id: 'early', timestamp: 0, rolls: [], getFlag: () => ({})};
  const later = {id: 'later', timestamp: 1, rolls: [voyage('Actor.A', 'trip')], getFlag: () => ({})};
  messages.push(first, later);
  const context = vm.createContext({
    Hooks: {on: (name, fn) => hooks.set(name, fn), once: (name, fn) => hooks.set(name, fn)},
    game: {messages, i18n: {lang: 'fr', localize: x => x}, user: {id: 'player'}, users: {activeGM: {id: 'gm'}}},
    foundry: {utils: {deepClone: structuredClone}},
  });
  const {namespace} = await loadSystemModule('helpers/vehicle-logbook.js', context);
  const rows = ship => namespace.prepareVehicleLogbook({uuid: ship, getFlag() { return []; }});
  await hooks.get('ready')();
  assert.equal(ordinaryReads, 0);
  assert.equal(rows('Actor.A')[0].messageId, 'later');
  assert.equal(rows('Actor.B').length, 0);
  assert.equal(ordinaryReads, 100);
  later.rolls = [voyage('Actor.B', 'trip')];
  await hooks.get('updateChatMessage')(later);
  assert.equal(rows('Actor.A').length, 0);
  assert.equal(rows('Actor.B').length, 1);
  first.rolls = [voyage('Actor.B', 'trip')];
  await hooks.get('updateChatMessage')(first);
  assert.equal(rows('Actor.B')[0].messageId, 'later');
  messages.pop();
  hooks.get('deleteChatMessage')(later);
  assert.equal(rows('Actor.B')[0].messageId, 'early');
  first.rolls = [];
  await hooks.get('updateChatMessage')(first);
  assert.equal(rows('Actor.B').length, 0);
  messages.push(later);
  await hooks.get('createChatMessage')(later);
  assert.equal(rows('Actor.B').length, 1);
  assert.equal(ordinaryReads, 200);
});

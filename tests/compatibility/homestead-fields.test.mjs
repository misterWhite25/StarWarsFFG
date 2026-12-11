import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import {loadSystemModule} from '../load-system-module.mjs';

const context = vm.createContext({
  foundry: {utils: {getProperty: (source, path) => path.split('.').reduce((value, key) => value?.[key], source)}},
  game: {i18n: {localize: key => key}},
});
const {namespace} = await loadSystemModule('helpers/homestead-fields.js', context);
const {activateHomesteadFields, homesteadFieldUpdate, homesteadResources} = namespace;

test('new bases read and write the canonical resource fields', () => {
  const system = {cost: {value: 250}, consumables: {value: 1, duration: 'months'}};
  assert.deepEqual({...homesteadResources(system)}, {cost: 250, quantity: 1, duration: 'months'});
  assert.deepEqual({...homesteadFieldUpdate('data.cost.value', '0', system)}, {'system.cost.value': 0});
  assert.deepEqual({...homesteadFieldUpdate('data.consumables.duration', '3 jours', system)}, {'system.consumables.duration': '3 jours'});
  assert.throws(() => homesteadFieldUpdate('data.consumables.value', '-1', system), /NonnegativeValue/);
  assert.throws(() => homesteadFieldUpdate('name', ' ', system), /EmptyName/);
});

test('legacy resources take precedence per field, including zero and an empty duration', () => {
  const system = {cost: {value: 250}, consumables: {value: 1, duration: 'months'},
    stats: {cost: {value: 0}, consumables: {duration: ''}}};
  assert.deepEqual({...homesteadResources(system)}, {cost: 0, quantity: 1, duration: ''});
  assert.deepEqual({...homesteadFieldUpdate('data.cost.value', '25', system)}, {'system.stats.cost.value': 25});
  assert.deepEqual({...homesteadFieldUpdate('data.consumables.value', '2', system)}, {'system.consumables.value': 2});
  assert.deepEqual({...homesteadFieldUpdate('data.consumables.duration', 'jours', system)}, {'system.stats.consumables.duration': 'jours'});
});

test('base controls save only in edit mode, and group inventory retains direct edits', async () => {
  const updates = [];
  let change;
  const input = {
    name: 'data.consumables.value', value: '2',
    addEventListener(event, callback) {assert.equal(event, 'change');change = callback;},
  };
  const sheet = {
    isEditable: true,
    actor: {type: 'homestead', isOwner: true, _source: {system: {}}, async update(data) {updates.push({...data});}},
    element: {querySelectorAll: () => [input]},
  };
  activateHomesteadFields(sheet);
  const event = {stopImmediatePropagation() {}};
  await change(event);
  assert.equal(updates.length, 0);
  sheet._manualEditMode = true;
  await change(event);
  assert.deepEqual(updates, [{'system.consumables.value': 2}]);
  sheet.actor.isOwner = false;
  await change(event);
  assert.equal(updates.length, 1);
  sheet.actor.isOwner = true;
  sheet.actor.type = 'groupinventory';
  sheet._manualEditMode = false;
  await change(event);
  assert.equal(updates.length, 2);
});

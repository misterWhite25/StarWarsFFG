import assert from 'node:assert/strict';
import {loadSystemModule} from '../load-system-module.mjs';
import test from 'node:test';
import vm from 'node:vm';

const api = await loadSystemModule('helpers/refresh-trees.js', vm.createContext(), {
  'helpers/actor-helpers.js': {xpLogEarn() {}, xpLogSpend() {}},
});
const {planTreeRefresh, treeLookup} = api.namespace;

function fixture() {
  const node = {name: 'Bout portant', description: 'Old', islearned: true, 'links-right': true, cost: 5};
  const item = {id: 'local', name: 'Commando', type: 'specialization', _source: {system: {talents: {
    talent0: node, talent1: {...node, islearned: false}, talent2: {...node, name: 'Custom'},
  }}}};
  const source = {name: 'COMMANDO', id: 'pack', system: {talents: {
    talent0: {name: 'Bout Portant', description: 'First', islearned: false, cost: 20},
    talent1: {name: 'Bout Portant', description: 'Second'},
    talent2: {name: 'Different', description: 'Other'},
  }}};
  return {actor: {items: [item]}, source};
}

test('Legacy specialization refresh preserves ranks, costs, connections and unknown slots', () => {
  const {actor, source} = fixture();
  const original = structuredClone(actor);
  const plan = planTreeRefresh(actor, treeLookup([source]));
  assert.deepEqual(actor, original);
  assert.deepEqual(JSON.parse(JSON.stringify(plan.updates)), [{
    _id: 'local', 'system.talents.talent0.description': 'First', 'system.talents.talent1.description': 'Second',
  }]);
  assert.equal(plan.rows[0].skipped, 1);
  const nodes = actor.items[0]._source.system.talents;
  nodes.talent0.description = 'First';
  nodes.talent1.description = 'Second';
  assert.equal(planTreeRefresh(actor, treeLookup([source])).updates.length, 0);
});

test('Do not guess a missing or ambiguous specialization, prefer a known source ID', () => {
  const {actor, source} = fixture();
  const duplicates = [source, {...source, id: 'other'}];
  assert.equal(planTreeRefresh(actor, treeLookup([])).updates.length, 0);
  assert.equal(planTreeRefresh(actor, treeLookup(duplicates)).updates.length, 0);
  actor.items[0]._stats = {compendiumSource: 'Compendium.example.talents.Item.pack'};
  assert.equal(planTreeRefresh(actor, treeLookup(duplicates)).updates.length, 1);
});

test('The catalogue index deduplicates aliases and rejects conflicting source identifiers', () => {
  const {actor, source} = fixture();
  const item = actor.items[0];
  const names = {en: 'Commando', fr: 'Commando'};
  source.flags = {'swffg-compendium-bilingual': {names}};
  const lookup = treeLookup([source, {...source, id: 'other', name: 'Medic', flags: {}}]);
  assert.equal(lookup(item), source);
  item.flags = {core: {sourceId: 'Compendium.example.talents.Item.other'}};
  item._stats = {compendiumSource: 'Compendium.example.talents.Item.pack'};
  assert.equal(lookup(item), null);
  assert.equal(planTreeRefresh(actor, lookup).updates.length, 0);
});

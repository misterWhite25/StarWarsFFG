import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {loadSystemModule} from '../load-system-module.mjs';
import {foundryFile} from '../foundry-runtime.mjs';

const modifier = {modtype: 'Stat', mod: 'Soak', value: 2};
let serial = 0;
const operatorsURL = foundryFile('common/data/operators.mjs');
const operators = operatorsURL ? await import(operatorsURL) : {
  ForcedReplacement: {create: value => ({value})}, DataFieldOperator: {get: op => op.value},
};

async function load() {
  const context = vm.createContext({foundry: {utils: {equals: (a,b) => JSON.stringify(a) === JSON.stringify(b), randomID: () => String(++serial)}, data: {operators}}});
  return (await loadSystemModule('migration/legacy-tree-effects.mjs', context, {
    'helpers/modifiers.js': {default: {
      explodeMod: (modType, mod) => [{modType, mod}],
      getModKeyPath: () => 'system.stats.soak.value',
    }},
  })).namespace.migrateLegacyTreeEffects;
}

function tree(type) {
  const field = type === 'specialization' ? 'talents' : 'upgrades';
  const prefix = type === 'specialization' ? 'talent' : 'upgrade';
  return {type, field, prefix, system: {[field]: {
    [prefix + '0']: {islearned: true, description: 'Keep', attributes: {'old.key': modifier, attrExisting: modifier}},
    [prefix + '1']: {islearned: false, attributes: {'old.key': modifier}},
  }}, effects: [{id: 'existing', name: 'attrExisting', disabled: false, custom: 'Keep', system: {changes: [{key:'system.stats.soak.value',type:'add',value:2}]}}]};
}

// A new facade and VM on each attempt ensure recovery uses only committed document data.
function openItem(data, fail = {}) {
  const calls = {renames: 0, creates: [], updates: 0};
  const item = {uuid: 'Actor.owner.Item.tree', type: data.type, _source: data,
    getFlag() { return data.checkpoint; },
    async setFlag(_scope, _key, plan) { data.checkpoint = structuredClone(plan); return this; },
    async unsetFlag() { delete data.checkpoint; return this; },
    getEmbeddedDocument(_type, id) { return this.getEmbeddedCollection().get(id); },
    async update(patch) {
      if (fail.renameVeto) return undefined;
      calls.renames++;
      for (const [path, op] of Object.entries(patch)) {
        const [, field, slot] = path.split('.');
        data.system[field][slot].attributes = structuredClone(operators.DataFieldOperator.get(op));
      }
      if (fail.afterRename) throw Error('Disconnected after item update');
      return this;
    },
    getEmbeddedCollection() {
      const effects = data.effects.map(effect => ({...effect,
        updateSource(patch, opts) {
          assert.equal(opts.dryRun, true);
          return Object.fromEntries(Object.entries(patch).filter(([k, v]) => JSON.stringify(effect[k]) !== JSON.stringify(v)));
        },
        async update(patch) {
          calls.updates++;
          if (fail.afterAdopt) {
            effect.name = patch.name;
            throw Error('Disconnected after effect rename');
          }
          Object.assign(effect, structuredClone(patch));
          return this;
        },
      }));
      effects.get = id => effects.find(effect => effect.id === id);
      return effects;
    },
    async createEmbeddedDocuments(_type, docs, options) {
      assert.equal(options.keepId, true);
      calls.creates.push(docs.map(doc => doc.name));
      const created = docs.slice(0, fail.limit ?? docs.length).map(doc =>
        fail.strip ? {name: doc.name, id: doc._id, disabled: doc.disabled} : {...structuredClone(doc), id: doc._id});
      data.effects.push(...created);
      if (fail.afterCreate) throw Error('Disconnected after effect create');
      return created;
    },
  };
  return {item, calls};
}

for (const type of ['specialization', 'forcepower', 'signatureability']) {
  test(type + ' resumes partial effect creation and preserves existing effects, keys and learned state', async () => {
    const data = tree(type);
    const before = structuredClone(data);
    const veto = openItem(data, {renameVeto: true});
    await assert.rejects((await load())(veto.item), /did not persist/);
    assert.deepEqual(data.system, before.system);
    assert.deepEqual(data.effects, before.effects);
    assert.ok(data.checkpoint);

    const written = openItem(data, {afterRename: true});
    await assert.rejects((await load())(written.item), /Disconnected/);
    assert.equal(data.effects.length, 1);
    const slots = data.system[data.field];
    const learned = slots[data.prefix + '0'], unlearned = slots[data.prefix + '1'];
    assert.equal(learned.description, 'Keep');
    assert.equal(Object.hasOwn(learned.attributes, 'old.key'), false);
    assert.equal(Object.hasOwn(unlearned.attributes, 'old.key'), false);
    const active = Object.keys(learned.attributes).find(key => key !== 'attrExisting');
    const inactive = Object.keys(unlearned.attributes)[0];
    assert.notEqual(active, inactive);

    const partial = openItem(data, {limit: 1});
    await assert.rejects((await load())(partial.item), /Incomplete tree effect/);
    assert.equal(data.effects.length, 2);
    const committed = openItem(data, {afterCreate: true});
    await assert.rejects((await load())(committed.item), /Disconnected/);
    assert.deepEqual(Array.from(committed.calls.creates[0]), [inactive]);
    const retry = openItem(data);
    await (await load())(retry.item);
    assert.deepEqual(retry.calls, {renames: 0, creates: [], updates: 0});
    assert.equal(data.effects.length, 3);
    assert.equal(data.effects.find(effect => effect.name === active).disabled, false);
    assert.equal(data.effects.find(effect => effect.name === inactive).disabled, true);
    assert.deepEqual(data.effects.find(effect => effect.name === active).system.changes,
      [{key: 'system.stats.soak.value', type: 'add', value: 2}]);
    assert.deepEqual(data.effects[0], before.effects[0]);
  });
}

test('renaming an existing legacy effect reuses its embedded id after a lost response', async () => {
  const data = tree('forcepower');
  delete data.system.upgrades.upgrade1;
  data.effects.push({id: 'old', name: 'old.key', flags: {custom: true}});
  const first = openItem(data, {afterAdopt: true});
  await assert.rejects((await load())(first.item), /Disconnected after effect rename/);
  const retry = openItem(data);
  await (await load())(retry.item);
  assert.deepEqual(retry.calls, {renames: 0, creates: [], updates: 1});
  assert.equal(data.effects.length, 2);
  assert.equal(data.effects[1].id, 'old');
  assert.deepEqual(data.effects[1].flags, {custom: true});
  assert.ok(Object.hasOwn(data.system.upgrades.upgrade0.attributes, data.effects[1].name));
});

test('a hook that saves only the planned name cannot acknowledge a complete effect', async () => {
  const data = tree('signatureability');
  data.system.upgrades.upgrade1.attributes = {attrPreviouslyRenamed: modifier};
  const damaged = openItem(data, {strip: true});
  await assert.rejects((await load())(damaged.item), /Incomplete tree effect/);
  const originalIds = data.effects.map(effect => effect.id);
  assert.ok(data.checkpoint);
  const retry = openItem(data);
  await (await load())(retry.item);
  assert.equal(retry.calls.updates, 2);
  assert.equal(retry.calls.creates.length, 0);
  assert.deepEqual(data.effects.map(effect => effect.id), originalIds);
  assert.equal(data.effects.at(-1).name, 'attrPreviouslyRenamed');
  assert.equal(data.checkpoint, undefined);
});

test('a modern tree key cannot appropriate another item modifier or an unrelated effect', async () => {
  for (const conflict of ['top', 'different']) {
    const data = tree('specialization');
    if (conflict === 'top') data.system.attributes = {attrExisting: modifier};
    else data.effects[0].system.changes[0].value = 99;
    const before = structuredClone(data);
    await assert.rejects((await load())(openItem(data).item), /Conflicting tree/);
    assert.deepEqual(data, before);
  }
});

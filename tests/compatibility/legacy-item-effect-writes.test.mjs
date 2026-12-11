import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {loadSystemModule} from '../load-system-module.mjs';

async function fixture() {
  const effects = new Map(), writes = [];
  effects.find = predicate => [...effects.values()].find(predicate);
  const context = vm.createContext({structuredClone, foundry: {
    utils: {deepClone: structuredClone, expandObject: structuredClone},
    data: {operators: {ForcedDeletion: class {}}},
  }});
  const modifiers = (await loadSystemModule('helpers/modifiers.js', context, {
    'dice/pool.js': {DicePoolFFG: class {}},
  })).namespace.default;
  const {ItemFFG} = (await loadSystemModule('items/item-ffg.js', context, {
    'helpers/modifiers.js': {default: modifiers}, 'items/itembase-ffg.js': {default: class {}},
    'popout-editor.js': {default: class {}}, 'helpers/item-helpers.js': {default: {}},
    'helpers/item-view-data.mjs': {summarizeItemQualities() {}},
    'helpers/reviewed-talent-state.js': {applyJuryItemData() {}, talentChoiceDescription() {}},
  })).namespace;
  const strict = {strictMigration: true};
  const item = Object.assign(new ItemFFG(), {
    uuid: 'Actor.old.Item.gear', type: 'gear', img: 'gear.webp',
    system: {encumbrance: {value: 2}, attributes: {
      attr1: {modtype: 'Stat', mod: 'Soak', value: 1}, attr2: {modtype: 'Stat', mod: 'Soak', value: 2},
    }},
    getEmbeddedCollection: () => effects,
    async createEmbeddedDocuments(_type, sources) {
      const created = [];
      for (const {name, changes} of sources) {
        if (this.vetoCreate === name) continue;
        const clean = rows => structuredClone(rows).map(row => ({phase: 'initial', priority: null, ...row}));
        const effect = {id: 'id' + name, name, uuid: this.uuid + '.ActiveEffect.' + name,
          _source: {system: {changes: clean(changes)}},
          updateSource({system}, {dryRun}) {
            assert.equal(dryRun, true);
            return JSON.stringify(this._source.system.changes) === JSON.stringify(clean(system.changes)) ? {} : {system};
          },
          async update(data) {
            if (item.vetoUpdate === name) return undefined;
            writes.push('update ' + name);
            this._source.system.changes = clean(data['system.changes']);
            return this;
          },
        };
        effects.set(effect.id, effect);
        writes.push('create ' + name);
        created.push(effect);
      }
      if (this.lostReply) throw Error('Disconnected after commit');
      return created;
    },
    async deleteEmbeddedDocuments(_type, ids) {
      for (const id of ids) if (this.vetoDelete !== id) effects.delete(id);
    },
  });
  const apply = data => modifiers.applyActiveEffectOnUpdate(item, {data: data ?? item.system}, strict);
  return {item, effects, writes, strict, apply};
}

test('migration retries a vetoed inherent effect and a partially accepted batch without duplicating effects', async () => {
  const {item, effects, writes, strict, apply} = await fixture();
  item.vetoCreate = '(inherent)';
  await assert.rejects(item._onCreateAEs(strict), /Unconfirmed/);
  assert.equal(effects.size, 0);
  item.vetoCreate = 'attr2';
  await item._onCreateAEs(strict);
  await assert.rejects(apply(), /attr2/);
  assert.equal(effects.size, 2);
  item.vetoCreate = null;
  await item._onCreateAEs(strict);
  await apply();
  await apply();
  assert.equal(effects.size, 3);
  assert.deepEqual(writes, ['create (inherent)', 'update (inherent)', 'create attr1', 'create attr2']);
});

test('migration recovers effects committed before a lost reply and detects a vetoed change or deletion', async () => {
  const {item, effects, writes, strict, apply} = await fixture();
  item.lostReply = true;
  await assert.rejects(item._onCreateAEs(strict), /Disconnected/);
  item.lostReply = false;
  await item._onCreateAEs(strict);
  item.vetoUpdate = '(inherent)';
  await assert.rejects(apply(), /Unconfirmed/);
  item.vetoUpdate = null;
  await apply();
  item.system.attributes.attr1.value = 9;
  item.vetoUpdate = 'attr1';
  await assert.rejects(apply(), /Unconfirmed/);
  item.vetoUpdate = null;
  await apply();
  assert.equal(effects.get('idattr1')._source.system.changes[0].value, 9);
  item.vetoDelete = 'idattr2';
  const keepFirst = {...item.system, attributes: {attr1: item.system.attributes.attr1}};
  await assert.rejects(apply(keepFirst), /deletion/);
  item.vetoDelete = null;
  await apply(keepFirst);
  assert.deepEqual([...effects.keys()], ['id(inherent)', 'idattr1']);
  assert.equal(writes.filter(write => write.startsWith('create')).length, 3);
});

test('retry repairs missing inherent rows in place and preserves existing values and metadata', async () => {
  const {item, effects, writes, strict, apply} = await fixture();
  item.type = 'armour';
  item.system.defence = {value: 1};
  item.system.soak = {value: 2};
  item.lostReply = true;
  await assert.rejects(item._onCreateAEs(strict), /Disconnected/);
  const effect = effects.get('id(inherent)');
  const original = effect._source.system.changes;
  const retained = {...original[0], value: 7, priority: 12};
  const custom = {...retained, key: 'system.customBonus'};
  effect._source.system.changes = [retained, custom];
  item.lostReply = false;
  item.vetoUpdate = '(inherent)';
  await assert.rejects(item._onCreateAEs(strict), /Unconfirmed/);
  item.vetoUpdate = null;
  await item._onCreateAEs(strict);
  await item._onCreateAEs(strict);
  assert.deepEqual(effect._source.system.changes, [retained, custom, ...original.slice(1)]);
  await apply();
  assert.equal(effect._source.system.changes.find(row => row.key === 'system.stats.soak.value').value, 2);
  assert.deepEqual(effect._source.system.changes.find(row => row.key === custom.key), custom);
  assert.equal(writes.filter(write => write === 'create (inherent)').length, 1);
});

test('retry preserves selected career skill slots and restores only the missing slots', async () => {
  const {item, effects, strict} = await fixture();
  item.type = 'career';
  await item._onCreateAEs(strict);
  const effect = effects.get('id(inherent)');
  const selected = {...effect._source.system.changes[0], key: 'system.skills.Astrogation.careerskill'};
  effect._source.system.changes = [selected];
  await item._onCreateAEs(strict);
  await item._onCreateAEs(strict);
  assert.equal(effect._source.system.changes.length, 8);
  assert.deepEqual(effect._source.system.changes[0], selected);
  assert.equal(effect._source.system.changes.filter(change => change.key === '(none)').length, 7);
});

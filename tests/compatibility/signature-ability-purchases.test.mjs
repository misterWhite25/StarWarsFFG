import { SYSTEM_ID } from "../../modules/system-id.mjs";
import {linkSystemModule} from '../load-system-module.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const packName = 'swffg-compendium-bilingual-steelers-core_rule.en-talents';
const uuid = id => 'Compendium.' + packName + '.Item.' + id;
const collection = new Map();
const index = [];
const pack = {documentName: 'Item', getIndex: async () => index, getDocument: async id => collection.get(uuid(id))};
const context = vm.createContext({
  fromUuid: async source => collection.get(source),
  game: {packs: new Map([[packName, pack]]), items: new Map(), i18n: {format: (_key, args) => JSON.stringify(args)}},
});
async function load(file) {
  const source = await readFile(new URL('../../modules/helpers/' + file, import.meta.url), 'utf8');
  return new vm.SourceTextModule(source, {context});
}
const signature = await load('signature-ability-purchases.js');
const advancement = await load('advancement.js');
await linkSystemModule(signature, async specifier => specifier.endsWith('advancement.js') ? advancement
  : new vm.SyntheticModule(['xpLogEarn', 'xpLogSpend'], function () {
    this.setExport('xpLogEarn', () => {});
    this.setExport('xpLogSpend', async (actor, _action, cost, available, _total, _status, {baseAvailable}) => {
      if (actor.failDebit) throw new Error('injected XP update failure');
      actor.spending.push({cost, available});
      actor.system.experience.available = baseAvailable;
    });
  }, {context}));
await signature.evaluate();
const {signatureAbilityChoices, purchaseSignatureAbility} = signature.namespace;
const {advancementTree, treeCost} = advancement.namespace;

function fixture() {
  const canonical = {type: 'career', _id: 'career', system: {signatureabilities: {}, specializations: {specA: {source: uuid('specA'), name: 'Fringer'}, specB: {source: uuid('specB'), name: 'Trader'}}}};
  const old = {type: 'career', id: 'embeddedCareer', name: 'Explorateur', _stats: {compendiumSource: uuid('career')}, system: {signatureabilities: {}}};
  const items = [old, ...['specA', 'specB', 'foreignSpec'].map(id => ({
    type: 'specialization', id: 'embedded-' + id, name: 'French ' + id,
    _stats: {compendiumSource: uuid(id)}, system: {talents: {talent16: {islearned: true}}},
  }))];
  const experience = {available: 70, total: 70};
  const actor = {
    items, system: {experience}, _source: {system: {experience}}, isOwner: true, spending: [],
    verifyEditModeIsNotEnabled: () => true,
    async createEmbeddedDocuments(_type, [data]) {
      const owned = {...data, id: 'embedded-' + data._id};
      this.items.push(owned);
      return [owned];
    },
    async deleteEmbeddedDocuments(_type, ids) {
      this.items = this.items.filter(item => !ids.includes(item.id));
    },
  };
  const abilities = ['alpha', 'beta'].map(id => {
    const data = {_id: id, type: 'signatureability', name: 'French ' + id, system: {base_cost: 30, uplink_nodes: {uplink0: true}}};
    canonical.system.signatureabilities[id] = {id, source: uuid(id), name: 'English ' + id};
    return {...data, id, uuid: uuid(id), pack: packName, effects: [], toObject: () => structuredClone(data)};
  });
  collection.clear();
  collection.set(uuid('career'), canonical);
  for (const ability of abilities) collection.set(ability.uuid, ability);
  index.splice(0, index.length, canonical, ...abilities);
  return {actor, abilities};
}

test('older bilingual career resolves linked abilities and only lists qualifying in-career specializations', async () => {
  const {actor, abilities} = fixture();
  actor.items[2].system.talents.talent16.islearned = false;
  const {groups} = await signatureAbilityChoices(actor);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].id, 'embedded-specA');
  assert.equal(groups[0].items[0].source, abilities[0].uuid);
  assert.equal(groups[0].items[0].name, abilities[0].name);
});

test('a ranked talent linked to the required slot qualifies without buying that talent again', async () => {
  const {actor, abilities} = fixture();
  const specialization = actor.items[1];
  specialization.system.talents.talent16 = {name: 'Endurci', isRanked: true, islearned: false};
  specialization.flags = {[SYSTEM_ID]: {existingTalentSlots: {talent16: 'enduring'}}};
  const talent = {id: 'enduring', type: 'talent', name: 'Endurci', system: {ranks: {ranked: true, current: 1}}};
  actor.items.push(talent);

  assert.equal((await signatureAbilityChoices(actor)).groups[0].id, specialization.id);
  assert.equal(actor.system.experience.available, 70);
  assert.equal(await purchaseSignatureAbility(actor, abilities[0], specialization.id), true);
  assert.equal(actor.system.experience.available, 40);
  assert.equal(talent.system.ranks.current, 1);
  assert.equal(specialization.system.talents.talent16.islearned, false);
});

test('a stale link cannot satisfy the signature ability requirement', async () => {
  const {actor, abilities} = fixture();
  const specialization = actor.items[1];
  specialization.system.talents.talent16 = {name: 'Endurci', isRanked: true, islearned: false};
  specialization.flags = {[SYSTEM_ID]: {existingTalentSlots: {talent16: 'deleted'}}};
  const result = await purchaseSignatureAbility(actor, abilities[0], specialization.id);
  assert.match(result.warning, /NoMatch/);
  assert.equal(actor.system.experience.available, 70);
});

test('serial purchases enforce one attachment per specialization and debit XP once', async () => {
  const {actor, abilities} = fixture();
  const results = await Promise.all(abilities.map(ability => purchaseSignatureAbility(actor, ability, 'embedded-specA')));
  assert.equal(results[0], true);
  assert.match(results[1].warning, /NoMatch/);
  const purchased = actor.items.find(item => item.type === 'signatureability');
  assert.equal(purchased.flags[SYSTEM_ID].signatureAbilitySpecialization, 'embedded-specA');
  assert.equal(purchased._stats.compendiumSource, abilities[0].uuid);
  assert.equal(actor.system.experience.available, 40);
  assert.equal(actor.spending.length, 1);
  assert.match((await purchaseSignatureAbility(actor, abilities[0], 'embedded-specB')).warning, /NoMatch/);
  assert.equal(await purchaseSignatureAbility(actor, abilities[1], 'embedded-specB'), true);
  assert.equal(actor.system.experience.available, 10);
});

test('insufficient XP and failed persistence leave the character unchanged', async () => {
  const {actor, abilities} = fixture();
  actor.system.experience.available = 29;
  assert.match((await purchaseSignatureAbility(actor, abilities[0], 'embedded-specA')).warning, /NotEnoughXP/);
  actor.system.experience.available = 70;
  actor.failDebit = true;
  await assert.rejects(purchaseSignatureAbility(actor, abilities[0], 'embedded-specA'), /injected XP update failure/);
  assert.equal(actor.items.filter(item => item.type === 'signatureability').length, 0);
  assert.equal(actor.system.experience.available, 70);
});

test('signature upgrade availability follows the printed connections and costs', () => {
  const upgrades = {
    upgrade0: {name: 'First', visible: true, size: 'single', 'links-top-1': true},
    upgrade1: {name: 'Second', visible: true, size: 'single', 'links-top-1': true},
    upgrade4: {name: 'Third', visible: true, size: 'double', 'links-top-2': true, cost: 15},
  };
  const item = {type: 'signatureability', system: {upgrades}};
  const reachable = () => [...advancementTree(item, [], {strict: true}).open].sort();
  assert.deepEqual(reachable(), ['upgrade0', 'upgrade1']);
  upgrades.upgrade0.islearned = true;
  assert.deepEqual(reachable(), ['upgrade0', 'upgrade1']);
  upgrades.upgrade1.islearned = true;
  assert.deepEqual(reachable(), ['upgrade0', 'upgrade1', 'upgrade4']);
  assert.equal(treeCost(item, 'upgrade0'), 10);
  assert.equal(treeCost(item, 'upgrade4'), 15);
});


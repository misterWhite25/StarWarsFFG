import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import {loadSystemModule} from '../load-system-module.mjs';

async function fixture() {
  const effects = [];
  const items = [];
  const experience = {available: 40, total: 40};
  const source = {...experience};
  const actor = {
    _source: {system: {experience: source}},
    system: {skills: {Astrogation: {rank: 0, careerskill: true}}, experience,
      stats: {forcePool: {max: 1}}},
    log: [],
    async createEmbeddedDocuments(type, inputs) {
      if (type === 'Item') {
        const created = inputs.map(item => ({...item, id: 'item'}));
        items.push(...created);
        return created;
      }
      const effect = {...inputs[0], id: 'effect'};
      effects.push(effect);
      this.system.skills.Astrogation.rank++;
      experience.available += effect.changes[1].value;
      return [effect];
    },
    async deleteEmbeddedDocuments(type, [id]) {
      if (type === 'Item') return items.splice(items.findIndex(item => item.id === id), 1);
      const [effect] = effects.splice(effects.findIndex(entry => entry.id === id), 1);
      this.system.skills.Astrogation.rank--;
      experience.available -= effect.changes[1].value;
      return [effect];
    },
    getEmbeddedCollection: () => effects,
    getFlag() { return this.log; },
    async setFlag(_scope, _key, entries) { this.log = entries; },
  };
  const ctx = vm.createContext({foundry: {utils: {randomID: () => 'purchase'}}});
  const module = await loadSystemModule('helpers/actor-xp-purchases.js', ctx, {
    'helpers/effects.js': {default: {changeType: () => ({type: 'add'})}},
    'helpers/actor-helpers.js': {
      xpLogEarn() {},
      async xpLogSpend(doc, description, cost, available, total, id, {baseAvailable} = {}) {
        if (doc.rejectLog) throw new Error('Rejected XP log');
        if (baseAvailable !== undefined) {
          source.available = baseAvailable;
          experience.available = available;
        }
        doc.log.unshift({action: 'purchased', description, xp: {cost, available, total}, id});
      },
    },
  });
  return {logic: module.namespace, actor, effects, items};
}

test('repeating the same rank confirmation spends XP once and refund restores the effect and log', async () => {
  const {logic, actor, effects} = await fixture();
  const quote = logic.skillRankQuote(actor, 'Astrogation');
  await Promise.all([logic.purchaseRank(actor, quote), logic.purchaseRank(actor, quote)]);
  assert.equal(effects.length, 1);
  assert.equal(actor.system.skills.Astrogation.rank, 1);
  assert.equal(actor.system.experience.available, 35);
  assert.equal(actor.log.length, 1);

  await logic.refundRankPurchase(actor, actor.log[0].id);
  assert.equal(effects.length, 0);
  assert.equal(actor.system.skills.Astrogation.rank, 0);
  assert.equal(actor.system.experience.available, 40);
  assert.equal(actor.log[0].action, 'refunded');
  assert.equal(actor.log[1].id, undefined);
});

test('a power purchase verifies the Force rating and rolls back its item if the XP write fails', async () => {
  const {logic, actor, items} = await fixture();
  const power = {type: 'forcepower', system: {required_force_rating: 2}};
  const options = {checkForceRating: true, description: 'Force power'};
  const refused = await logic.purchaseActorItem(actor, power, 10, options);
  assert.match(refused.reason, /FRTooLow$/);
  assert.equal(items.length, 0);

  actor.system.stats.forcePool.max = 2;
  actor.rejectLog = true;
  await assert.rejects(logic.purchaseActorItem(actor, power, 10, options), /Rejected XP log/);
  assert.equal(items.length, 0);
  assert.equal(actor.system.experience.available, 40);
});

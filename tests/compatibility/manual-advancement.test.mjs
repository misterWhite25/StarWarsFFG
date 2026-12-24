import { SYSTEM_ID } from "../../modules/system-id.mjs";
import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import {loadSystemModule} from '../load-system-module.mjs';

async function fixture() {
  const raw = {available: 40, total: 40};
  const experience = {available: 30, total: 40};
  const effect = {name: 'forceEffect', disabled: true};
  const actor = {
    uuid: 'Actor.test',
    isOwner: true,
    _source: {system: {experience: raw}},
    system: {experience},
    getFlag() { return this.log; },
    verifyEditModeIsNotEnabled() { return !this.editing; },
    async update(fields) {
      this.attempts++;
      if (this.veto) return;
      const available = fields['system.experience.available'];
      const total = fields['system.experience.total'] ?? raw.total;
      experience.available += available - raw.available;
      Object.assign(raw, {available, total});
      experience.total = total;
      this.log = fields[`flags.${SYSTEM_ID}.xpLog`];
      return this;
    },
    attempts: 0,
  };
  const makeNode = (name, cost = '5') => ({name, cost, size: 'single', visible: true, islearned: false});
  const item = {
    uuid: 'Actor.test.Item.power', id: 'power', name: 'Sense', type: 'forcepower', actor, effects: [effect],
    system: {upgrades: {
      upgrade0: {...makeNode('Control'), 'links-top-1': true, attributes: {[effect.name]: {}}},
      upgrade4: {...makeNode('Duration'), 'links-top-1': true},
    }},
    async update(fields) {
      const [path, value] = Object.entries(fields)[0];
      if (!this.veto) this.system.upgrades[path.split('.')[2]].islearned = value;
      return this.veto ? undefined : this;
    },
  };
  actor.items = new Map([[item.id, item]]);
  const context = vm.createContext({game: {settings: {get: () => false}}, CONFIG: {logger: console}});
  const mocks = {
    'helpers/item-helpers.js': {default: {async syncAEStatus(document, effects) {
      for (const effect of effects) effect.disabled = !document.system.upgrades.upgrade0.islearned;
    }}},
    'helpers/effects.js': {default: {}},
  };
  const force = (await loadSystemModule('helpers/force-power-purchases.mjs', context, mocks)).namespace;
  const xp = (await loadSystemModule('helpers/actor-xp-purchases.js', context, mocks)).namespace;
  return {actor, item, effect, force, xp};
}

test('manual XP adjustment saves base values and the effective log in a single update', async () => {
  const {actor, xp} = await fixture();
  for (const input of ['', '0', '3.2', '2 XP']) {
    assert.equal((await xp.adjustXp(actor, input, 'Session')).reason, 'SWFFG.XP.Adjust.Invalid');
  }
  assert.equal(actor.attempts, 0);

  actor.veto = true;
  await assert.rejects(xp.adjustXp(actor, 7, 'Session'), /adjustment was refused/);
  assert.equal(actor._source.system.experience.available, 40);
  assert.equal(actor.log, undefined);
  actor.veto = false;

  await xp.adjustXp(actor, '-7', 'Correction');
  assert.equal(actor.attempts, 2);
  assert.deepEqual(actor._source.system.experience, {available: 33, total: 33});
  assert.deepEqual({...actor.log[0].xp}, {cost: -7, available: 23, total: 33});
  assert.equal(actor.log[0].action, 'adjusted');
  assert.equal(actor.log[0].description, 'Correction');
});

test('Force power purchase checks connections and charges a confirmed upgrade only once', async () => {
  const {actor, item, effect, force} = await fixture();
  assert.equal(force.forcePowerUpgradeQuote(item, 'upgrade4').reason, 'SWFFG.Advancement.PowerUpgradePrerequisite');
  const quote = force.forcePowerUpgradeQuote(item, 'upgrade0');
  await Promise.all([force.purchaseForcePowerUpgrade(item, quote), force.purchaseForcePowerUpgrade(item, quote)]);
  assert.equal(actor.attempts, 1);
  assert.equal(actor.system.experience.available, 25);
  assert.equal(actor.log.length, 1);
  assert.equal(item.system.upgrades.upgrade0.islearned, true);
  assert.equal(effect.disabled, false);
  assert.equal(force.forcePowerUpgradeQuote(item, 'upgrade4').cost, 5);
});

test('Force power upgrade and its effect are restored when Foundry refuses the XP write', async () => {
  const {actor, item, effect, force} = await fixture();
  const quote = force.forcePowerUpgradeQuote(item, 'upgrade0');
  item.veto = true;
  await assert.rejects(force.purchaseForcePowerUpgrade(item, quote), /upgrade update was refused/);
  assert.equal(actor.attempts, 0);
  item.veto = false;
  actor.veto = true;
  await assert.rejects(force.purchaseForcePowerUpgrade(item, quote), /XP purchase update was refused/);
  assert.equal(actor.system.experience.available, 30);
  assert.equal(actor.log, undefined);
  assert.equal(item.system.upgrades.upgrade0.islearned, false);
  assert.equal(effect.disabled, true);

  actor.veto = false;
  await force.purchaseForcePowerUpgrade(item, quote);
  assert.equal(actor.system.experience.available, 25);
  assert.equal(actor.log.length, 1);
  assert.equal(effect.disabled, false);
});

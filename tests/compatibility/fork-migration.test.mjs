import { SYSTEM_ID } from "../../modules/system-id.mjs";
import {linkSystemModule} from '../load-system-module.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

function getProperty(object, path) {
  return path.split('.').reduce((value, key) => value?.[key], object);
}

function setProperty(object, path, value) {
  const keys = path.split('.');
  const last = keys.pop();
  const parent = keys.reduce((node, key) => node[key] ??= {}, object);
  parent[last] = structuredClone(value);
}

async function setup(version, report = null, user = {id: 'gm', isGM: true}, modifiers = {}) {
  const saved = [], messages = [], errors = [];
  const context = vm.createContext({
    game: {system: {version: '0.0.2'}, user, users: {activeGM: {id: 'gm'}},
      settings: {get: (_ns, key) => key === 'systemMigrationVersion' ? version : 'mandar',
        set: async (...args) => { saved.push(args); if (args[1] === 'systemMigrationVersion') version = args[2]; }},
      i18n: {format: key => key, localize: key => key}},
    foundry: {utils: {deepClone: structuredClone, getProperty, setProperty}, applications: {handlebars: {renderTemplate: async () => 'updated'}}},
    CONFIG: {logger: {log() {}, warn() {}, error() {}}},
    CONST: {CHAT_MESSAGE_STYLES: {OTHER: 0}},
    ChatMessage: {create: data => messages.push(data)},
    ui: {notifications: {warn() {}, error: (...args) => errors.push(args)}}
  });
  const mod = new vm.SourceTextModule(await readFile(new URL('../../modules/swffg-migration.js', import.meta.url), 'utf8'), {context});
  await linkSystemModule(mod, spec => {
    const exports = spec.includes('active-effects-v14') ? {ensureActiveEffectsV14: async () => report}
      : spec.includes('legacy-tree-effects') ? {migrateLegacyTreeEffects: async () => {}}
      : spec.includes('data-operators') ? {deleteDataField() {}} : {default: spec.includes('modifiers') ? modifiers : {}};
    return new vm.SyntheticModule(Object.keys(exports), function() {
      for (const [key, value] of Object.entries(exports)) this.setExport(key, value);
    }, {context});
  });
  await mod.evaluate();
  return {update: mod.namespace.handleUpdate, saved, messages, errors, game: context.game};
}

for (const version of ['0.0.1', '2.3.0', '', '1.907']) {
  test(`world ${version || 'new'} updates to Tonio without unsupported prompt or obsolete conversions`, async () => {
    const run = await setup(version);
    await run.update();
    assert.deepEqual(run.saved, [[SYSTEM_ID, 'systemMigrationVersion', '0.0.2']]);
    assert.equal(run.messages.length, 1);
  });
}
test('current Tonio version does not repeat update notifications', async () => {
  const run = await setup('0.0.2');
  await run.update();
  assert.equal(run.saved.length, 0);
  assert.equal(run.messages.length, 0);
});
test('failed v14 effect migration still blocks version registration', async () => {
  const run = await setup('0.0.1', {failed: ['actor'], lockedPacks: []});
  await run.update();
  assert.equal(run.saved.length, 0);
  assert.equal(run.messages.length, 0);
  assert.equal(run.errors.length, 1);
});

test('players and secondary GMs leave world migration to the active GM', async () => {
  for (const user of [{id: 'player', isGM: false}, {id: 'otherGM', isGM: true}]) {
    const run = await setup('0.0.1', null, user);
    assert.equal(await run.update(), false);
    assert.equal(run.saved.length, 0);
    assert.equal(run.messages.length, 0);
  }
});

async function legacyWorld(logs, modifiers) {
  const run = await setup('1.906', null, undefined, modifiers);
  const actors = logs.map((log, id) => ({
    id, uuid: 'Actor.' + id, type: 'minion', items: [], log, writes: 0,
    getFlag(_scope, key) { if (key === 'xpLog') return this.log; return this.flags?.[key]; },
    async setFlag(_scope, key, value) {
      if (key === 'xpLog') { this.log = value; this.writes++; }
      else { (this.flags ??= {})[key] = structuredClone(value); }
      return this;
    },
  }));
  run.game.actors = Object.assign(actors, {get: id => actors[id]});
  run.game.items = [];
  return {...run, actors};
}

const legacyPurchase = '<b>2024-08-08</b>: spent <b>10</b> XP on <b>Pilotage</b> (5 available, 15 total)';
const legacyGrant = '<b>2024-09-10</b>: GM granted <b>45</b> XP, reason: mission (50 available, 60 total)';

test('legacy XP migration preserves mixed history in order and writes only converted logs', async () => {
  const current = {action: 'granted', id: 'existing', xp: {cost: 5}, custom: {old: true}};
  const unknown = 'Entrée ancienne, format personnalisé';
  const run = await legacyWorld([[current, legacyPurchase, unknown, legacyGrant], [current, unknown], []]);
  assert.equal(await run.update(), true);
  const [first, second, third] = run.actors;
  assert.equal(first.log[0], current);
  assert.equal(first.log[2], unknown);
  assert.deepEqual(structuredClone(first.log[1]), {action: 'purchased', date: '2024-08-08',
    description: 'Pilotage', xp: {cost: '10', available: '5', total: '15'}});
  assert.deepEqual(structuredClone(first.log[3]), {action: 'granted', date: '2024-09-10',
    description: 'mission', xp: {cost: '45', available: '50', total: '60'}});
  assert.deepEqual([first.writes, second.writes, third.writes], [1, 0, 0]);
  assert.equal(run.saved.length, 1);
});

test('legacy migration waits for XP writes and retries a rejected or vetoed history update', async () => {
  for (const veto of [false, true]) {
    const run = await legacyWorld([[legacyPurchase], [legacyGrant]]);
    const [first, second] = run.actors;
    const save = second.setFlag;
    let reached, finish;
    const started = new Promise(resolve => { reached = resolve; });
    second.setFlag = () => new Promise((resolve, reject) => {
      reached();
      finish = () => veto ? resolve(undefined) : reject(Error('Failed write'));
    });
    const pending = run.update();
    await started;
    assert.equal(run.saved.length, 0);
    finish();
    assert.equal(await pending, false);
    assert.equal(run.saved.length, 0);
    assert.equal(run.messages.length, 0);
    assert.equal(run.errors.length, 1);
    assert.deepEqual(second.log, [legacyGrant]);
    second.setFlag = save;
    assert.equal(await run.update(), true);
    assert.equal(first.writes, 1);
    assert.equal(second.writes, 1);
    assert.equal(run.saved.length, 1);
  }
});

// Rebuild the VM and its documents from the stored source to simulate a Foundry restart.
function oldCampaign(failure) {
  const base = {characteristics: {Brawn: {value: 2}}, skills: {Vigilance: {rank: 1}},
    stats: {soak: {value: 2}, wounds: {max: 8}, defence: {melee: 0, ranged: 0}, encumbrance: {max: 6}}};
  const itemSource = id => ({id, flags: {[SYSTEM_ID]: {}}, effects: [], attempts: 0});
  const actors = ['first', 'second'].map(id => ({
    id, flags: {[SYSTEM_ID]: {xpLog: [legacyPurchase]}}, system: structuredClone(base),
    gear: itemSource(id + '-gear'), statWrites: 0,
  }));
  const world = itemSource('world');
  let version = '1.906';
  const saves = [], messages = [];
  function interrupt(point) {
    if (failure === point) {
      failure = null;
      throw new Error('Interrupted at ' + point);
    }
  }
  function document(source) {
    return {
      id: source.id, _source: source, flags: source.flags,
      getFlag(scope, key) { return source.flags[scope]?.[key]; },
      async setFlag(scope, key, value) {
        if (key === 'xpLog' && source.id === 'second') interrupt('xp-write');
        setProperty(source, 'flags.' + scope + '.' + key, value);
        return this;
      },
    };
  }
  function gear(source, parent) {
    return {...document(source), type: 'gear', name: source.id, parent, uuid: 'Item.' + source.id,
      toJSON: () => ({system: {}}),
      async _onCreateAEs() {
        source.attempts++;
        if (!source.effects.includes('inherent')) source.effects.push('inherent');
      },
    };
  }
  function actor(source) {
    const doc = {...document(source), uuid: 'Actor.' + source.id, type: 'rival',
      get system() {
        const system = structuredClone(source.system);
        const bonus = source.gear.effects.filter(effect => effect === 'modifier').length;
        system.characteristics.Brawn.value += bonus;
        system.stats.soak.value += 2 + bonus;
        system.stats.wounds.max += bonus;
        system.skills.Vigilance.rank += bonus;
        return system;
      },
      async update(changes) {
        const previousBrawn = source.system.characteristics.Brawn.value;
        const previousThreshold = source.system.stats.encumbrance.max;
        function write(path, value) {
          if (path === 'system' || (path.startsWith('system.') && typeof value === 'object' && value !== null)) {
            for (const [key, nested] of Object.entries(value)) write(path + '.' + key, nested);
            return;
          }
          setProperty(source, path, value);
          if (!path.startsWith('system.')) return;
          source.statWrites++;
          if (source.id === 'second' && path === 'system.stats.soak.value') interrupt('stat-saved');
        }
        for (const [path, value] of Object.entries(changes)) write(path, value);
        // The native actor hook adjusts this threshold whenever a Brawn update accompanies it.
        const newBrawn = source.system.characteristics.Brawn.value;
        if (previousBrawn !== newBrawn) source.system.stats.encumbrance.max = previousThreshold + newBrawn - previousBrawn;
        return this;
      },
    };
    const equipment = gear(source.gear, doc);
    doc.items = Object.assign([equipment], {get: id => id === equipment.id ? equipment : undefined});
    return doc;
  }
  async function boot() {
    const run = await setup(version, null, undefined, {applyActiveEffectOnUpdate(item) {
      const source = item._source;
      if (source === world) interrupt('world-item');
      if (!source.effects.includes('modifier')) source.effects.push('modifier');
      if (source === actors[1].gear) interrupt('owned-effect-saved');
    }});
    const documents = actors.map(actor);
    run.game.actors = Object.assign(documents, {get: id => documents.find(doc => doc.id === id)});
    run.game.items = [gear(world, null)];
    const set = run.game.settings.set;
    run.game.settings.set = async (...args) => {
      await set(...args);
      version = args[2];
      saves.push(args[2]);
    };
    const result = await run.update();
    messages.push(...run.messages);
    return result;
  }
  return {boot, actors, world, saves, messages, get version() { return version; }};
}

for (const failure of ['world-item', 'owned-effect-saved', 'stat-saved']) {
  test('legacy 1.907 resumes after ' + failure + ' with the original stat targets and a single effect', async () => {
    const campaign = oldCampaign(failure);
    assert.equal(await campaign.boot(), false);
    assert.equal(campaign.version, '1.906');
    assert.deepEqual(campaign.saves, []);
    assert.deepEqual(campaign.messages, []);
    const first = campaign.actors[0];
    const firstWrites = first.statWrites;
    assert.ok(firstWrites > 0);
    if (failure === 'owned-effect-saved') assert.deepEqual(campaign.actors[1].gear.effects, ['inherent', 'modifier']);
    if (failure === 'stat-saved') assert.equal(campaign.actors[1].system.stats.soak.value, 1);

    assert.equal(await campaign.boot(), true);
    assert.equal(campaign.version, '0.0.2');
    assert.deepEqual(campaign.saves, ['0.0.2']);
    assert.equal(campaign.messages.length, 1);
    assert.equal(first.statWrites, firstWrites);
    assert.equal(first.gear.attempts, 1);
    for (const actor of campaign.actors) {
      assert.deepEqual(actor.gear.effects, ['inherent', 'modifier']);
      assert.equal(actor.system.stats.soak.value, 1);
      assert.equal(actor.system.stats.wounds.max, 7);
      assert.equal(actor.system.skills.Vigilance.rank, 0);
      assert.equal(actor.system.characteristics.Brawn.value, 1);
      assert.equal(actor.system.stats.encumbrance.max, 6);
      assert.equal(actor.flags[SYSTEM_ID].xpLog[0].action, 'purchased');
    }
    assert.deepEqual(campaign.world.effects, ['inherent', 'modifier']);
    const after = structuredClone(campaign.actors);
    const worldAttempts = campaign.world.attempts;
    assert.equal(await campaign.boot(), true);
    assert.deepEqual(campaign.actors, after);
    assert.equal(campaign.world.attempts, worldAttempts);
    assert.deepEqual(campaign.saves, ['0.0.2']);
    assert.equal(campaign.messages.length, 1);
  });
}

test('an interrupted XP write stops before converting actor effects or changing their source stats', async () => {
  const campaign = oldCampaign('xp-write');
  assert.equal(await campaign.boot(), false);
  assert.deepEqual(campaign.saves, []);
  assert.deepEqual(campaign.messages, []);
  for (const actor of campaign.actors) {
    assert.equal(actor.statWrites, 0);
    assert.deepEqual(actor.gear.effects, []);
    assert.equal(actor.system.stats.soak.value, 2);
  }
  assert.equal(await campaign.boot(), true);
  assert.deepEqual(campaign.saves, ['0.0.2']);
  for (const actor of campaign.actors) assert.equal(actor.system.stats.soak.value, 1);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {loadSystemModule} from '../load-system-module.mjs';

async function table(size = 100) {
  const events = new Map(), timers = [];
  let inventoryReads = 0, writes = 0, onSettingChange;
  const actors = Array.from({length: size}, (_, i) => ({
    id: 'a' + i, documentName: 'Actor', type: 'character', name: 'Pilote ' + i, img: i + '.webp',
    system: {stats: {credits: {value: i, reserve: 0}}}, included: true,
    getFlag() { return this.included; },
    get items() { inventoryReads++; return [{id: 'kit', name: 'Kit', type: 'gear', system: {quantity: {value: 1}}}]; },
  }));
  const byId = new Map(actors.map(actor => [actor.id, actor]));
  let state = {
    possessions: {session: 'original', rows: actors.map(({id, name, img}) => ({id, name, img, items: [{id: 'kit', name: 'Kit', type: 'gear', quantity: 1}]}))},
    credits: {session: 'credits', rows: actors.map(({id, name, img}, i) => ({id, name, img, balances: [i, 0, i]}))},
  };
  const ctx = vm.createContext({
    setTimeout(fn) { timers.push(fn); return fn; },
    clearTimeout(fn) { const i = timers.indexOf(fn); if (i !== -1) timers.splice(i, 1); }, structuredClone,
    Hooks: {once(key, fn) { this.on(key, fn); }, on(key, fn) { if (!events.has(key)) events.set(key, []); events.get(key).push(fn); }},
    document: {querySelector: () => ({})}, window: {innerWidth: 1200},
    foundry: {applications: {api: {ApplicationV2: class { async render() {} bringToFront() {} }}}},
    game: {ready: true, i18n: {localize: key => key, format: key => key}, user: {isActiveGM: true, isGM: true},
      actors: {get: id => byId.get(id), filter: predicate => [...byId.values()].filter(predicate)},
      settings: {register(_system, _key, options) { onSettingChange = options.onChange; }, get: () => state, set(_system, _key, value) { writes++; state = value; }}},
  });
  await loadSystemModule('helpers/pilotage-assets.mjs', ctx, {
    'applications/legacy-sheet-layout.js': {isCompendiumDocument() { return false; }},
    'helpers/pilotage-credit-payments.mjs': {showCreditPayment() {}},
  });
  return {actors, byId, timers, notifySetting() { onSettingChange(state); }, get state() { return state; }, get reads() { return inventoryReads; }, get writes() { return writes; },
    fire(key, ...args) { for (const fn of events.get(key) ?? []) fn(...args); },
    async flush() { while (timers.length) timers.shift()(); await new Promise(resolve => setImmediate(resolve)); }};
}

test('overlapping pilotage updates read only the affected inventories and publish a single change', async () => {
  const t = await table();
  const first = t.actors[0], second = t.actors[1];
  for (let i = 0; i < 10; i++) t.fire('updateActor', first, {system: {stats: {wounds: {value: i}}}});
  t.fire('updateItem', {parent: second});
  t.fire('updateActiveEffect', {parent: {documentName: 'Item', parent: second}});
  await t.flush();
  assert.equal(t.reads, 2);
  assert.equal(t.writes, 0);

  const old = t.state;
  first.name = 'Zed';
  second.system.stats.credits.value = 42;
  t.fire('updateActor', first, {name: first.name});
  t.fire('updateActor', second, {'system.stats.credits.value': 42});
  await t.flush();
  assert.equal(t.reads, 4);
  assert.equal(t.writes, 1);
  assert.equal(t.state.credits.rows.at(-1).name, 'Zed');
  assert.equal(t.state.credits.rows.find(row => row.id === second.id).balances[0], 42);
  assert.equal(t.state.possessions.rows.at(-1).name, 'Zed');
  assert.equal(old.credits.rows[0].name, 'Pilote 0');
  assert.equal(old.possessions.rows[0].name, 'Pilote 0');
});

test('both shared lists follow exclusion, return and deletion of a world actor', async () => {
  const t = await table(3), actor = t.actors[1];
  for (const [hook, change, count] of [
    ['updateActor', () => { actor.included = false; }, 2],
    ['updateActor', () => { actor.included = true; }, 3],
    ['deleteActor', () => { t.byId.delete(actor.id); }, 2],
  ]) {
    change();
    t.fire(hook, actor, {});
    await t.flush();
    for (const kind of ['credits', 'possessions']) {
      assert.equal(t.state[kind].rows.length, count);
      assert.equal(t.state[kind].rows.some(row => row.id === actor.id), count === 3);
    }
  }
  t.byId.set(actor.id, actor);
  t.fire('userConnected');
  await t.flush();
  assert.equal(t.state.credits.rows.length, 3);
});

test('world items, compendium and synthetic actors, and inactive shares do not schedule snapshot work', async () => {
  const t = await table(1);
  t.fire('updateItem', {parent: null});
  t.fire('updateActor', {...t.actors[0], pack: 'world.test'}, {});
  t.fire('createItem', {parent: {...t.actors[0], isToken: true}});
  assert.equal(t.timers.length, 0);
  t.state.credits = null;
  t.state.possessions = null;
  t.fire('updateActor', t.actors[0], {});
  assert.equal(t.timers.length, 0);
  assert.equal(t.writes, 0);
});

test('a newly shared session reconciles changes made in flight without rescanning on later notifications', async () => {
  const t = await table(3);
  t.fire('init');
  t.actors[0].name = 'Nouveau nom';
  t.notifySetting();
  await t.flush();
  assert.equal(t.reads, 3);
  assert.equal(t.writes, 1);
  assert.ok(t.state.possessions.rows.some(row => row.name === 'Nouveau nom'));
  t.notifySetting();
  await t.flush();
  assert.equal(t.reads, 3);
});

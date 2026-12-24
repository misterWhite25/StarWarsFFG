import { SYSTEM_ID } from "../../modules/system-id.mjs";
import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import {loadSystemModule} from '../load-system-module.mjs';

const {namespace: workshop} = await loadSystemModule('helpers/kit-workshop.js', vm.createContext({}));
const {HARDPOINT_PATH, installationPlan, minimumSlots, modChanges, modificationOptions, vehicleHardpoints, workshopEffectAvailable} = workshop;

function vehicle(slots, items = []) {
  return {documentName: 'Actor', system: {spaceShip: true, stats: {customizationHardPoints: {value: slots}, hyperdrive: {value: 2}}}, items};
}

function kit(id, slots) {
  return {type: 'shipattachment', uuid: 'Compendium.equipment.items.Item.' + id, system: {hardpoints: {value: slots}}};
}

test('the installation plan previews the chosen shield zone and enforces the slot budget', () => {
  const shield = kit('8d7e4bd566ffb5ac', 2);
  assert.equal(installationPlan(vehicle(1), shield).reason, 'NotEnoughSlots');
  assert.equal(installationPlan(vehicle(3), shield).needsArc, true);
  const plan = installationPlan(vehicle(3), shield, {arc: 'port'});
  assert.equal(plan.after, 1);
  assert.equal(plan.effects[0].key, 'system.stats.shields.port');
  assert.equal(plan.effects[0].value, 1);
});

test('a vessel with zero free slots can replace a single weapon in its existing mount', () => {
  const old = {id: 'existing', type: 'shipweapon', system: {firingarc: {aft: true}}};
  const weapon = {type: 'shipweapon', system: {}};
  assert.equal(minimumSlots(vehicle(0), weapon), 1);
  const target = vehicle(0, [old]);
  assert.equal(minimumSlots(target, weapon), 0);
  assert.equal(installationPlan(target, weapon).reason, 'NotEnoughSlots');
  const replacement = installationPlan(target, weapon, {replaceId: old.id});
  assert.equal(replacement.reason, null);
  assert.equal(replacement.replaced, old);
  assert.equal(replacement.needsArc, false);
  assert.equal(replacement.after, 0);
  weapon.system.itemmodifier = [{name: 'Jumelé'}];
  assert.equal(minimumSlots(target, weapon), 1);
  assert.equal(installationPlan(target, weapon, {replaceId: old.id}).reason, 'NotEnoughSlots');
});

test('a broken kit suppresses its bonuses and still occupies its slots', () => {
  const shield = kit('8d7e4bd566ffb5ac', 2);
  shield.flags = {[SYSTEM_ID]: {vehicleWorkshop: {profile: 'shields', outOfService: true}}};
  const slot = {parent: shield, name: '(inherent)', system: {changes: [{key: HARDPOINT_PATH, type: 'add', value: -2}]}};
  assert.equal(workshopEffectAvailable(slot), true);
  assert.equal(workshopEffectAvailable({parent: shield, name: 'Shield bonus'}), false);
  assert.equal(modificationOptions(shield).length, 0);
  const target = {...vehicle(3), appliedEffects: [slot]};
  assert.equal(vehicleHardpoints(target).total, 5);
});

test('the hyperdrive can approach its base and modification limits without crossing them', () => {
  const hyperdrive = kit('870622dc6191992f', 1);
  const target = vehicle(2);
  target.system.stats.hyperdrive.value = 1.5;
  assert.equal(installationPlan(target, hyperdrive).effects[0].value, -.5);
  target.system.stats.hyperdrive.value = 1;
  assert.equal(modChanges(target, hyperdrive, {profile: 'hyperdrive'})[0].value, -.5);
  target.system.stats.hyperdrive.value = .5;
  assert.throws(() => modChanges(target, hyperdrive, {profile: 'hyperdrive'}), /HyperdriveMinimum/);
});

test('a recorded successful mod increases the next difficulty and charge', () => {
  const shield = kit('8d7e4bd566ffb5ac', 2);
  shield.flags = {[SYSTEM_ID]: {vehicleWorkshop: {profile: 'shields', attempts: [{rank: 0, result: 'success'}]}}};
  const [next] = modificationOptions(shield);
  assert.equal(next.rank, 1);
  assert.equal(next.difficulty, 4);
  assert.equal(next.cost, 2000);
});

test('deleting installed kits and weapons only removes their embedded items', async () => {
  const calls = [];
  const foundry = {documents: {modifyBatch: async operations => {
    for (const {action, documentName, parent, ids} of operations) {
      calls.push({action, documentName});
      assert.equal(action, 'delete');
      for (const id of ids) parent.items.delete(id);
    }
  }}};
  const {namespace} = await loadSystemModule('helpers/kit-workshop.js', vm.createContext({foundry}));
  const actor = {...vehicle(0, new Map()), uuid: 'Actor.vehicle', isOwner: true};
  const attachment = {...kit('shield', 2), id: 'shield', parent: actor};
  const weapon = {type: 'shipweapon', id: 'laser', parent: actor};
  const cargo = {type: 'gear', id: 'cargo', parent: actor};
  for (const item of [attachment, weapon, cargo]) actor.items.set(item.id, item);

  await Promise.all([
    namespace.deleteVehicleKit(actor, attachment),
    namespace.deleteVehicleKit(actor, attachment),
    namespace.deleteVehicleKit(actor, weapon),
  ]);
  assert.deepEqual(calls, [
    {action: 'delete', documentName: 'Item'},
    {action: 'delete', documentName: 'Item'},
  ]);
  assert.deepEqual([...actor.items.values()], [cargo]);
  await assert.rejects(namespace.deleteVehicleKit(actor, cargo), /Incompatible/);
  actor.isOwner = false;
  await assert.rejects(namespace.deleteVehicleKit(actor, attachment), /Forbidden/);
});

test('two vehicles consume separate units from the same current stock stack', async () => {
  let seq = 0;
  const foundry = {
    utils: {randomID: () => 'new' + ++seq},
    documents: {async modifyBatch(operations) {
      // Wait until both windows have had a chance to enter the installation.
      await Promise.resolve();
      for (const op of operations) {
        for (const data of op.data ?? []) op.parent.items.set(data._id, {...data, id: data._id});
        for (const update of op.updates ?? []) {
          const item = op.parent.items.get(update._id);
          const quantity = {value: update['system.quantity.value']};
          op.parent.items.set(update._id, {...item, system: {...item.system, quantity}});
        }
        for (const id of op.ids ?? []) op.parent.items.delete(id);
      }
    }},
  };
  const {namespace} = await loadSystemModule('helpers/kit-workshop.js', vm.createContext({foundry, structuredClone}));
  const targets = ['first', 'second', 'third'].map(id => ({
    ...vehicle(3), id, uuid: 'Actor.' + id, isOwner: true, items: new Map(),
  }));
  const buyer = {isOwner: true, items: new Map()};
  const source = kit('simple', 1);
  const stack = {...namespace.kitCargoData(source, source.uuid), parent: buyer, id: 'stack', uuid: 'Actor.buyer.Item.stack'};
  stack.system.quantity.value = 2;
  buyer.items.set(stack.id, stack);

  await Promise.all(targets.slice(0, 2).map(target => namespace.installVehicleKit(target, source, {stock: stack, reviewed: true})));
  assert.deepEqual(targets.map(target => target.items.size), [1, 1, 0]);
  assert.equal(buyer.items.has(stack.id), false);
  await assert.rejects(namespace.installVehicleKit(targets[2], source, {stock: stack, reviewed: true}), /StockMissing/);
  assert.equal(targets[2].items.size, 0);
});

test('workshops load one planet index on first focus and keep the latest query', async () => {
  let loadCount = 0, finish;
  const atlas = {findPlanets() {
    loadCount++;
    return new Promise(resolve => { finish = resolve; });
  }};
  const modules = new Map([
    ['swffg-compendium-bilingual-steelers-planets', {api: atlas}],
    [workshop.MARKET_MODULE, {api: {market: {}}}],
  ]);
  const opened = [];
  class App {
    async render() {
      const field = {value: '', isConnected: true, setAttribute() {}, removeAttribute() {}};
      const list = {setAttribute() {}, removeAttribute() {}, hasAttribute: () => true};
      const feedback = {};
      this.root = {querySelector: selector => ({
        '[name="planet"]': field, '[data-kit-planets]': list, '[data-kit-planet-feedback]': feedback,
      })[selector]};
      await this._renderHTML();
      opened.push(this);
    }
    bringToFront() {}
  }
  const game = {user: {}, actors: [], items: [], packs: [], modules, i18n: {lang: 'fr', localize: key => key}};
  const context = vm.createContext({game, innerWidth: 1000, innerHeight: 800,
    fetch: async () => ({ok: true, json: async () => ({entries: []})}),
    foundry: {applications: {api: {ApplicationV2: App}}},
  });
  const {namespace} = await loadSystemModule('helpers/kit-workshop-catalogue.js', context,
    {'helpers/roll-talents.js': {talentRank: () => 0}});
  for (const uuid of ['Actor.one', 'Actor.two']) {
    await namespace.openKitWorkshop({isEditable: true, actor: {...vehicle(4), uuid, isOwner: true}});
  }
  assert.equal(loadCount, 0);
  const [first, second] = opened;
  const pending = [first.showPlanets(), second.showPlanets()];
  first.root.querySelector('[name="planet"]').value = 'cite';
  pending.push(first.showPlanets());
  second.closePlanets();
  assert.equal(loadCount, 1);
  finish([{name: 'Zeta', key: 'exact', aliases: ['Cité']},
    {name: 'Alpha', key: 'prefix', mapNodes: [{name: 'Cité des Nuages'}]},
    {name: 'Beta', key: 'contains', aliases: ['La Cité']}]);
  await Promise.all(pending);
  assert.deepEqual(Array.from(first.planetChoices, planet => planet.key), ['exact', 'prefix', 'contains']);
  assert.equal(second.root.querySelector('[data-kit-planets]').hidden, true);
  await second.showPlanets();
  assert.equal(second.planetChoices[0], null);
  assert.equal(loadCount, 1);

  let compactCalls = 0;
  modules.get('swffg-compendium-bilingual-steelers-planets').api = {
    getMarketPlanets: async () => { compactCalls++; return [{key: 'clouds', name: 'Cloud City', mapNodeNames: ['Cité des Nuages']}]; },
    findPlanets: assert.fail,
  };
  await namespace.openKitWorkshop({isEditable: true, actor: {...vehicle(4), uuid: 'Actor.compact', isOwner: true}});
  const compact = opened.at(-1);
  compact.root.querySelector('[name="planet"]').value = 'cite';
  await compact.showPlanets();
  assert.deepEqual(Array.from(compact.planetChoices, planet => planet.key), ['clouds']);
  assert.equal(compactCalls, 1);
});

test('workshops request detail fields only for possible packs and share commercial entries across openings', async () => {
  const calls = [];
  function pack(id, index, details, visible = true) {
    return {collection: id, title: id, visible, documentName: 'Item', index: new Map(index.map((row, i) => [i, row])),
      async getIndex() { calls.push(id); return details; }};
  }
  const ordinary = {_id: 'one', type: 'shipweapon', name: 'Cannon', system: {}};
  const linked = {_id: 'two', type: 'shipweapon', name: 'Linked', system: {qualities: {Linked: 1}}};
  const upgrade = {_id: 'kit', type: 'shipattachment', name: 'Engine', system: {hardpoints: {value: 2}}};
  const mod = {_id: 'mod', type: 'itemattachment', name: 'Sight', system: {type: 'weapon', hardpoints: {value: 1}}};
  const armourKit = {...mod, _id: 'armour', name: 'Quick-release straps', system: {...mod.system, type: 'armour'}};
  const universal = {...mod, _id: 'universal', name: 'Universal clips', system: {...mod.system, type: 'all'}};
  const saberPart = {...universal, _id: 'a2a47cdecbb60284', name: 'Saber emitter'};
  const gearKit = {...mod, _id: 'gear', name: 'Gear-only kit', system: {...mod.system, type: 'gear'}};
  const equipment = workshop.MARKET_MODULE + '.en-items';
  const fittings = [mod, armourKit, universal, saberPart, gearKit];
  const packs = [
    pack('vehicles', [ordinary, linked, upgrade], [ordinary, linked, upgrade]),
    pack(equipment, fittings, fittings),
    pack('legacy', [{}], []), pack('empty', [], []),
    pack('talents', [{type: 'talent'}], []), pack('hidden', [ordinary], [ordinary], false),
  ];
  const commercial = 'Compendium.vehicles.Item.one';
  let apiCalls = 0, release;
  const api = {getKitCatalogueEntries() {
    apiCalls++;
    return new Promise(resolve => { release = resolve; });
  }};
  const opened = new Map();
  class App {
    async render() {
      const results = {scrollTop: 0}, pagination = {};
      this.root = {querySelector: name => name === '[data-kit-results]' ? results : pagination};
      await this._renderHTML();
      opened.set(this.key, this);
    }
    bringToFront() {}
  }
  const game = {user: {}, actors: [], items: [], packs, modules: new Map([[workshop.MARKET_MODULE, {api: {market: api}}]]),
    i18n: {lang: 'fr', localize: key => key, format: (key, data) => key + data.count}};
  const context = vm.createContext({game, innerWidth: 1000, innerHeight: 800, foundry: {applications: {api: {ApplicationV2: App}}}});
  const {namespace} = await loadSystemModule('helpers/kit-workshop-catalogue.js', context,
    {'helpers/roll-talents.js': {talentRank: () => 0}});
  const ship = {...vehicle(0, [{type: 'shipweapon', id: 'existing', system: {}}]), uuid: 'Actor.ship', isOwner: true};
  const weapon = {documentName: 'Item', uuid: 'Item.gun', type: 'weapon', isOwner: true, system: {hardpoints: {current: 1}}};
  const armour = {...weapon, type: 'armour', uuid: 'Item.armour', system: {hardpoints: {current: 1}}};
  const turret = {...weapon, type: 'shipweapon', uuid: 'Item.turret'};
  const pending = [
    namespace.openKitWorkshop({isEditable: true, actor: ship}),
    ...[weapon, armour, turret].map(item => namespace.openKitWorkshop({isEditable: true, item})),
  ];
  assert.equal(apiCalls, 1);
  release([{uuid: commercial, names: {en: 'Cannon', fr: 'Pièce légère'}}]);
  await Promise.all(pending);
  assert.deepEqual(calls.sort(), ['empty', 'legacy', equipment, 'vehicles'].sort());
  const shipApp = opened.get(ship.uuid);
  function html(app) { app.drawResults(); return app.root.querySelector('[data-kit-results]').innerHTML; }
  assert.match(html(shipApp), /Pièce légère/);
  assert.doesNotMatch(html(shipApp), /Linked|Engine|Sight/);
  shipApp.query = 'piece'; assert.match(html(shipApp), /Pièce légère/);
  shipApp.query = ''; shipApp.type = 'shipattachment'; assert.doesNotMatch(html(shipApp), /Engine|Pièce légère/);
  shipApp.onlyFits = false; assert.match(html(shipApp), /Engine/);
  shipApp.onlyFits = true; ship.system.stats.customizationHardPoints.value = 2; assert.match(html(shipApp), /Engine/);
  shipApp.type = 'shipweapon'; ship.system.stats.customizationHardPoints.value = 0; ship.items.pop();
  assert.doesNotMatch(html(shipApp), /Pièce légère|Linked/);
  const weaponApp = opened.get(weapon.uuid);
  const turretApp = opened.get(turret.uuid);
  for (const app of [weaponApp, turretApp]) {
    app.draw();
    assert.match(app.root.innerHTML, /WeaponKits/);
    app.type = 'weapon';
    assert.match(html(app), /Sight/);
    assert.doesNotMatch(html(app), /Quick-release|Universal clips|Gear-only/);
  }
  weapon.system.hardpoints.current = 0; assert.doesNotMatch(html(weaponApp), /Sight/);
  const armourApp = opened.get(armour.uuid);
  armourApp.draw();
  assert.match(armourApp.root.innerHTML, /ArmorKits/);
  assert.match(html(armourApp), /Quick-release/);
  assert.match(html(armourApp), /Universal clips/);
  assert.doesNotMatch(html(armourApp), /Saber emitter|Cannon|Engine|Sight|Gear-only/);
  armourApp.type = 'all';
  assert.match(html(armourApp), /Universal clips/);
  assert.doesNotMatch(html(armourApp), /Quick-release/);
  armourApp.type = 'armour';
  assert.doesNotMatch(html(armourApp), /Universal clips/);
  armour.system.hardpoints.current = 0;
  assert.doesNotMatch(html(armourApp), /Quick-release/);
  armourApp.onlyFits = false;
  assert.match(html(armourApp), /Quick-release/);

  // With the old market API, opening remains possible after a failed fetch and the next window retries.
  let attempts = 0;
  const warnings = [];
  context.ui = {notifications: {warn: key => warnings.push(key)}};
  context.fetch = async () => {
    attempts++;
    if (attempts === 1) throw Error('offline');
    return {ok: true, json: async () => ({entries: [{uuid: commercial, names: {fr: 'Réessayé'}}]})};
  };
  delete api.getKitCatalogueEntries;
  const legacy = (await loadSystemModule('helpers/kit-workshop-catalogue.js', context,
    {'helpers/roll-talents.js': {talentRank: () => 0}})).namespace;
  await legacy.openKitWorkshop({isEditable: true, actor: {...ship, uuid: 'Actor.first'}});
  await legacy.openKitWorkshop({isEditable: true, actor: {...ship, uuid: 'Actor.retry'}});
  assert.equal(attempts, 2);
  assert.deepEqual(warnings, ['SWFFG.KitWorkshop.CatalogueUnavailable']);
  assert.equal(opened.get('Actor.retry').rows.get(commercial).name, 'Réessayé');
});

test('armour workshops search a seller, buy stock and install the chosen fitting from the character sheet', async () => {
  const marketId = workshop.MARKET_MODULE;
  const owner = {id: 'pc', uuid: 'Actor.pc', documentName: 'Actor', type: 'character', name: 'Owner', isOwner: true,
    system: {stats: {credits: {value: 100}}}, items: []};
  const armour = {uuid: 'Actor.pc.Item.suit', documentName: 'Item', type: 'armour', name: 'Suit', actor: owner,
    isOwner: true, system: {hardpoints: {current: 1}}};
  const kit = {uuid: 'Item.straps', type: 'itemattachment', name: 'Release straps', isOwner: true,
    system: {type: 'armour', hardpoints: {value: 1}, rarity: {value: 2}, price: {value: 75}}};
  const owned = {...kit, uuid: 'Actor.pc.Item.personal', name: 'Custom fitting', parent: owner, getFlag: () => undefined};
  const incompatible = {...kit, uuid: 'Item.scope', system: {...kit.system, type: 'weapon'}};
  owner.items.push(owned);
  const builder = {render() { this.rendered = true; }};
  const calls = [];
  let purchased, descriptions = 0;
  const names = {en: kit.name, fr: 'Fixations à largage rapide'};
  const api = {
    getKitCatalogueNames: async () => [{uuid: kit.uuid, names}],
    getKitCatalogueEntries: async () => { descriptions++; return [{uuid: kit.uuid, names, description: 'Description traduite'}]; },
    async prepareAvailability(spec) { calls.push(['seller', spec.uuid, spec.actorUuid]); return builder; },
    async quotePurchase(user, spec) { calls.push(['quote', spec.uuid, spec.actorUuid]); return {price: 75}; },
    async purchase(spec, {id}) {
      calls.push(['buy', spec.uuid, spec.price]);
      const receipt = {id, sourceUuid: spec.uuid};
      purchased = {id: 'bought', uuid: 'Actor.pc.Item.bought', type: 'gear', name: 'Bought fitting', parent: owner,
        flags: {[marketId]: {purchase: receipt}}, system: {quantity: {value: 1}},
        getFlag: (scope, key) => purchased.flags[scope]?.[key]};
      owner.items.push(purchased);
      return receipt;
    },
  };
  let app;
  class App {
    async render() {
      const results = {scrollTop: 0}, pagination = {};
      this.root = {querySelector: selector => selector === '[data-kit-results]' ? results : pagination};
      await this._renderHTML();
      app = this;
    }
    bringToFront() {}
  }
  const game = {user: {character: owner}, actors: [owner], items: [kit], packs: [],
    modules: new Map([[marketId, {api: {market: api}}]]), i18n: {lang: 'fr', localize: key => key, format: key => key}};
  const context = vm.createContext({game, innerWidth: 1000, innerHeight: 800, fromUuid: async id => id === kit.uuid ? kit : incompatible,
    foundry: {utils: {randomID: () => 'receipt-id'}, applications: {api: {ApplicationV2: App, DialogV2: {confirm: async () => true}}}}});
  const sheet = {isEditable: true, item: armour};
  const {namespace} = await loadSystemModule('helpers/kit-workshop-catalogue.js', context, {
    'helpers/roll-talents.js': {talentRank: () => 0},
    'helpers/kit-workshop-stock.mjs': {requestStockInstallation: (target, stock, options) => {
      calls.push(['install', target, stock, options.reviewed, options.sourceUuid]);
    }},
  });
  await namespace.openKitWorkshop(sheet);
  app.draw();
  const visible = () => app.root.querySelector('[data-kit-results]').innerHTML;
  assert.match(visible(), /Custom fitting/);
  owned.system = {...owned.system, quantity: {value: 0}};
  app.drawResults();
  assert.doesNotMatch(visible(), /Custom fitting/);
  owned.system.quantity.value = 1;
  owner.isOwner = false;
  app.drawResults();
  assert.doesNotMatch(visible(), /Custom fitting/);
  assert.equal(app.buyerActor, undefined);
  owner.isOwner = true;
  app.drawResults();
  assert.match(visible(), /Custom fitting/);
  app.draw = () => {};
  await app.execute('select', incompatible.uuid);
  assert.match(app.message, /Incompatible/);
  assert.equal(app.selected, null);
  assert.equal(descriptions, 0);
  game.i18n.lang = 'en';
  await app.execute('select', kit.uuid);
  assert.equal(descriptions, 0);
  game.i18n.lang = 'fr';
  await app.execute('select', kit.uuid);
  assert.equal(descriptions, 1);
  assert.equal(app.marketRows.get(kit.uuid).description, 'Description traduite');
  assert.equal(app.canBuy, false);
  await app.execute('search');
  assert.equal(builder.rendered, true);
  await builder._kitWorkshop.resolve({ffg: {success: 1}});
  assert.equal(app.canBuy, true);
  await app.execute('buy');
  assert.equal(app.stock, purchased);
  app.change({name: 'reviewed', checked: true});
  await app.execute('install');
  assert.deepEqual(calls, [
    ['seller', kit.uuid, owner.uuid], ['quote', kit.uuid, owner.uuid], ['buy', kit.uuid, 75],
    ['install', armour, purchased, true, kit.uuid],
  ]);
  assert.equal(app.selected, null);
  await app.execute('select', owned.uuid);
  assert.equal(app.selected, owned);
  app.change({name: 'reviewed', checked: true});
  await app.execute('install');
  assert.deepEqual(calls.at(-1), ['install', armour, owned, true, owned.uuid]);
});

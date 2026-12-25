import { SYSTEM_ID } from "../../modules/system-id.mjs";
import {linkSystemModule} from '../load-system-module.mjs';
import {loadSystemModule} from '../load-system-module.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

async function loadHelper(file, globals = {}) {
  const context = vm.createContext({CONFIG: {logger: {debug() {}}}, ...globals});
  const module = new vm.SourceTextModule(await readFile(new URL(`../../modules/helpers/${file}`, import.meta.url), 'utf8'), {context});
  await linkSystemModule(module, () => new vm.SyntheticModule(['default', 'getActiveEffectChanges', 'activeEffectChangesUpdate', 'deleteDataField'], function () {
    this.setExport('default', {});
    this.setExport('getActiveEffectChanges', effect => effect.changes);
    this.setExport('activeEffectChangesUpdate', changes => ({changes}));
    this.setExport('deleteDataField', () => {});
  }, {context}));
  await module.evaluate();
  return module.namespace.default;
}

test('null equipment entries do not prevent valid modifier effects from being synchronized', async () => {
  const helpers = await loadHelper('item-helpers.js');
  const updates = [];
  const effect = {name: 'bonus', changes: [{key: 'system.stats.soak.value', value: 1}], update: async data => updates.push(data)};
  const item = {type: 'armour', system: {
    itemmodifier: [null, {}, {system: {attributes: {bonus: {value: 2}}, rank_current: 3}}],
    itemattachment: [null, {system: {itemmodifier: [null, {system: {attributes: {bonus: {}}, active: false}}]}}]
  }, getEmbeddedCollection: () => [effect]};
  await helpers.syncAEStatus(item, [effect]);
  assert.equal(updates[0].changes[0].value, 6);
  assert.equal(await helpers.shouldUpdateAEStatus(item, effect), false);
  item.system = {};
  await helpers.syncAEStatus(item, [effect]);
  assert.equal(await helpers.shouldUpdateAEStatus(item, effect), true);
});

test('item sheet recursive search skips null entries while retaining nested matching keys', async () => {
  const helpers = await loadHelper('embeddeditem-helpers.js');
  const data = {itemmodifier: [null, {system: {'itemattachment[0]': {}, empty: null}}]};
  assert.deepEqual(Array.from(helpers.findKeysIncludingStringRecursively(data, 'itemattachment')), ['itemattachment[0]']);
  assert.deepEqual(Array.from(helpers.findKeysIncludingStringRecursively(null, 'itemattachment')), []);
});

test('legacy attribute markers are removed at every depth alongside null item entries', async () => {
  const helpers = await loadHelper('embeddeditem-helpers.js');
  const data = {'-=attr0': 1, children: [null, {'-=attr0': 2, '-=attr1': 3, attr0: 4}]};
  helpers.removeMatchingKeys(data, key => key.includes('-=attr'));
  assert.deepEqual(data, {children: [null, {attr0: 4}]});
});

test('equipping imported armour refreshes stale inherent bonuses without changing custom bonuses', async () => {
  const helpers = await loadHelper('item-helpers.js');
  const item = {type: 'armour', system: {soak: {value: 2}, defence: {value: 1}}};
  const effect = {name: '(inherent)', changes: [
    {key: 'system.stats.soak.value', value: 0},
    {key: 'system.stats.defence.melee', value: 0},
    {key: 'system.stats.defence.ranged', value: 0}
  ], async update(data) { this.changes = data.changes; }};
  await helpers.updateEncumbranceOnEquip(item, effect, true);
  assert.deepEqual(effect.changes.map(c => c.value), [2, 1, 1]);
  effect.name = 'custom';
  item.system.soak.value = 8;
  await helpers.updateEncumbranceOnEquip(item, effect, false);
  assert.equal(effect.changes[0].value, 2);
});

for (const [type,field] of [['specialization','talents'],['forcepower','upgrades']]) {
  test(`${type}: absent traits are skipped while learned and unlearned effect states are synchronized`, async () => {
    const helpers = await loadHelper('item-helpers.js'), updates = [];
    const effect = {name:'bonus', update:async data=>updates.push({...data})};
    const item = {type, system:{[field]:{
      missing:null, noAttributes:{islearned:true}, unrelated:{attributes:{other:{}},islearned:true},
      learned:{attributes:{bonus:{}},islearned:true}, unlearned:{attributes:{bonus:{}},islearned:false}
    }}};
    await helpers.syncAEStatus(item,[effect]);
    assert.deepEqual(updates,[{disabled:false},{disabled:true}]);
  });

  test(`${type}: a matching effect write failure propagates to the awaited caller`, async () => {
    const helpers = await loadHelper('item-helpers.js'), failure = Error('permission denied');
    const item = {type, system:{[field]:{learned:{attributes:{bonus:{}},islearned:true}}}};
    const effect = {name:'bonus', update:async()=>{throw failure;}};
    await assert.rejects(helpers.syncAEStatus(item,[effect]),error=>error===failure);
  });
}

test('a broken nested item parent reports the localized error before attempting lookup', async () => {
  const warnings = [];
  const helper = await loadHelper('embeddeditem-helpers.js', {
    game: {i18n: {localize: key => key}},
    ui: {notifications: {warn: message => warnings.push(message)}},
    fromUuid: () => assert.fail('Broken parent must not trigger a document lookup'),
  });
  const item = {flags: {[SYSTEM_ID]: {ffgUuid: 'Item.parent', ffgParent: {}}}};
  await assert.rejects(helper._getRealItem(item), {message: 'SWFFG.UI.Equipment.MissingParent'});
  assert.deepEqual(warnings, ['SWFFG.UI.Equipment.MissingParent']);
});

test('an attachment rejected for insufficient hardpoints makes no changes and transfers no effects', async () => {
  const attachment = {name: 'Scope', type: 'itemattachment', system: {type: 'weapon', hardpoints: {value: 2}, itemmodifier: []}};
  const context = vm.createContext({
    foundry: {
      appv1: {sheets: {ItemSheet: class {}}},
      utils: {randomID: () => 'nested', duplicate: structuredClone, setProperty: (obj, path, value) => { obj[path] = value; }},
    },
  });
  const {applyItemAttachment} = (await loadSystemModule('helpers/item-attachments.js', context, {
    'helpers/item-helpers.js': {default: {uniqueAttrs: async item => item, syncAEStatus: async () => {}}},
  })).namespace;

  const installed = [], updates = [], transfers = [];
  attachment.effects = [{name: 'Included effect'}];
  const item = {type: 'weapon', system: {hardpoints: {adjusted: 5, current: 1}, itemattachment: installed},
    async update(data) {
      updates.push(data);
      installed.splice(0, installed.length, ...data['system.itemattachment']);
    },
    async createEmbeddedDocuments(_type, data) { transfers.push(...data); return data; },
  };
  assert.deepEqual({...await applyItemAttachment(item, attachment)}, {
    reason: 'SWFFG.UI.Item.NotEnoughHardpoints', remaining: 1,
  });
  assert.deepEqual(installed, []);
  assert.deepEqual(updates, []);
  assert.deepEqual(transfers, []);

  item.system.hardpoints.current = 2;
  await applyItemAttachment(item, attachment);
  assert.equal(installed.length, 1);
  assert.equal(updates.length, 1);
  assert.deepEqual(transfers, attachment.effects);
});

async function loadEquipmentSheet(enrich = async (_item, text) => text) {
  const calls = [];
  class BaseSheet { getData() { return {item: this.item, data: this.item.toObject(false)}; } }
  const context = vm.createContext({foundry: {appv1: {sheets: {ItemSheet: BaseSheet}}},
    game: {i18n: {format: key => key}}, CONFIG: {FFG: {skills: {}}}});
  const sheetModule = new vm.SourceTextModule(await readFile(new URL('../../modules/items/item-sheet-ffg.js', import.meta.url), 'utf8'), {context});
  const dependencies = {
    kitDescription: (kit, text) => text ?? kit.system.description, applyItemAttachment() {}, transferItemEffects() {}, buySpecializationTalent() {}, setSpecializationTalent() {},
    specializationProgress: () => ({open: new Set(), local: new Set()}), specializationPurchase() {},
    specializationSources: () => ({specializations: [], standaloneTalents: []}),
    LegacyDialogV2: {}, deleteDataField() {}, enrichedSheetText: enrich,
    enrichTreeDescriptions() {}, summarizeItemQualities() {}, careerSkillChoices() {}, modifierChoicesForSkills() {},
    forcePowerEditor: {}, itemEditor: {}, xpLogSpend() {}, advancementTree: () => ({open: new Set(), local: new Set()}),
    affordable() {}, debitXp() {}, serializeXp() {}, specializationLinkChoices() {}, treeCost: () => 10,
  };
  await linkSystemModule(sheetModule, specifier => {
    const helper = specifier.endsWith('/popout-editor.js')
      ? {renderDiceImages(text) { calls.push(text); return 'dice ' + text; }}
      : {removeMatchingKeys() {}};
    const values = {default: helper, ...dependencies};
    return new vm.SyntheticModule(Object.keys(values), function () {
      for (const [key, value] of Object.entries(values)) this.setExport(key, value);
    }, {context});
  });
  await sheetModule.evaluate();
  return {Sheet: sheetModule.namespace.ItemSheetFFG, context, calls};
}

test('sheet contexts only render dice text consumed by the template and preserve multi-column upgrade links', async () => {
  const {Sheet, calls} = await loadEquipmentSheet();
  for (const type of ['gear', 'weapon', 'armour', 'shipweapon', 'forcepower', 'signatureability']) {
    const count = type === 'signatureability' ? 8 : 16;
    const upgrades = Object.fromEntries(Array.from({length: count}, (_, i) =>
      ['upgrade' + i, {size: i === 0 || i === 4 ? 'double' : 'single', islearned: i === 0}]));
    let snapshots = 0;
    const sheet = new Sheet();
    sheet.item = sheet.object = {type, system: {description: 'overview', hardpoints: {},
      special: {value: 'special'}, upgrades}, toObject(source) { assert.equal(source, false); snapshots++; return {type, system: structuredClone(this.system)}; }};
    sheet.position = {};
    const data = (await sheet.getData()).data;
    assert.deepEqual(calls.splice(0), type === 'forcepower' ? ['overview'] : type === 'weapon' ? ['special'] : []);
    assert.equal(snapshots, 1);
    assert.equal(sheet.item.system.enrichedDescription, undefined);
    assert.equal(data.enrichedDescription, 'overview');
    if (type === 'weapon') {
      sheet.item.system.special.value = '';
      assert.equal((await sheet.getData()).data.enrichedSpecial, '');
      assert.deepEqual(calls, []);
    }
    if (type === 'forcepower') assert.equal(data.renderedDesc, 'dice overview');
    if (type === 'forcepower' || type === 'signatureability') {
      assert.equal(data.upgrades.upgrade4.sizeInt, 2);
      assert.equal(data.upgrades.upgrade4.isTop2Learned, true);
      assert.equal(data.upgrades.upgrade4.isRightLearned, false);
    }
  }
});

test('expanding a kit reads the current modifiers and preserves markup and literal tildes', async () => {
  const {Sheet, context} = await loadEquipmentSheet();
  const sheet = new Sheet();
  sheet.item = {system: {itemattachment: [{system: {
    description: 'Overview', price: {value: 35}, rarity: {value: 2},
    itemmodifier: [
      {name: 'Mod ~ A', system: {description: '<p>A ~ B</p>', active: true}},
      {name: 'Mod B', system: {description: '<p>C</p>', active: false}},
    ],
  }}]}};
  let html;
  const row = {
    hasClass: () => false, toggleClass() {}, append() {},
    data: key => ({'item-type': 'itemattachment', 'item-index': 0})[key],
  };
  context.$ = element => element === row ? row : {hide() {}, slideDown() {}};
  context.game.i18n.localize = key => key;
  context.foundry.utils = {escapeHTML: String};
  context.foundry.applications = {ux: {TextEditor: {enrichHTML(value) { html = value; return value; }}}};
  await sheet._itemDisplayDesc(undefined, {currentTarget: row, preventDefault() {}});
  assert.match(html, /2<\/span>.*35<\/span>Overview/);
  assert.match(html, /Item\.Installed.*Mod ~ A<\/u>:&nbsp;<p>A ~ B<\/p>/);
  assert.match(html, /Item\.NotInstalled.*Mod B<\/u>:&nbsp;<p>C<\/p>/);
});

test('equipment sheets start the short and long descriptions together', async () => {
  const started = [];
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  const {Sheet} = await loadEquipmentSheet(async (_item, text) => {
    started.push(text);
    await pending;
    return 'HTML ' + text;
  });
  const sheet = new Sheet();
  sheet.item = sheet.object = {type:'gear', system:{description:'short', longDesc:'long'},
    toObject(){return {system:structuredClone(this.system)};}};
  sheet.position = {};
  const rendering = sheet.getData();
  try { assert.deepEqual(started, ['short', 'long']); } finally { release(); }
  const {data} = await rendering;
  assert.equal(data.enrichedDescription, 'HTML short');
  assert.equal(data.enrichedLongDesc, 'HTML long');
});

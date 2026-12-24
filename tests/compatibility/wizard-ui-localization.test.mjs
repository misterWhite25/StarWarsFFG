import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import {loadSystemModule} from '../load-system-module.mjs';
import {systemI18n} from '../system-i18n.mjs';

async function fixture(lang){
 const i18n=await systemI18n(lang),tables=[],selects=[],warnings=[];
 class Base{async _onRender(){} _prepareTabs(){return {};}}
 class DataTable {
  constructor(selector,options){tables.push({selector,options}); this.options=options;}
  column(){return {search:()=>this.options.searchCols[0].search};}
  buttons(){return this;}
  button(){return this;}
  active(){return this;}
  nodes(){return this;}
  node(){return this;}
  attr(){return this;}
 }
 class SlimSelect{constructor(options){selects.push(options);}setSelected(){}}
 const chain={on(){return this;},off(){return this;},next(){return this;},show(){return this;},find(){return this;},each(){return this;}};
 const game={i18n,user:{name:'R2-D2',isGM:true},users:[{active:true,isGM:true}],settings:{get:()=>0},socket:{on(){}},modules:new Map()};
 const context=vm.createContext({game,DataTable,SlimSelect,$:()=>chain,CONFIG:{FFG:{}},ui:{notifications:{warn:message=>warnings.push(message)}}});
 context.foundry={utils:{escapeHTML:value=>value},applications:{api:{ApplicationV2:Base,HandlebarsApplicationMixin:C=>C}}};
 const {CharacterCreator}=(await loadSystemModule('helpers/character-creator.js',context,{
  'items/item-sheet-ffg-v2.js':{ItemSheetFFGV2:class{}},
    'popout-editor.js':{default:class{}},
    'applications/legacy-dialog-v2.js':{LegacyDialogV2:class{}},'helpers/effects.js':{default:{}},
  'helpers/actor-helpers.js':{xpLogEarn(){},xpLogSpend(){}},'helpers/dice-helpers.js':{default:{}},
  'actors/actor-sheet-ffg.js':{sortDataBy(){},addIfNotExist(){}},
 })).namespace;
 return {wizard:new CharacterCreator(),CharacterCreator,i18n,tables,selects,context,warnings};
}

for(const lang of ['en','fr']){
 test(`${lang}: wizard table and select controls are localized while shop filters retain their identifiers`,async()=>{
  const f=await fixture(lang);
  const section={querySelector:id=>id};
  for (const id of ['culture','hook','force_attitude','startingBonus']) f.wizard.createStepSelect(section,id,null,()=>{});
  f.wizard.createGearTable(section, {gearCatalogue: [], availableCredits: 0}, () => '');
  assert.equal(f.tables.length,1);assert.equal(f.selects.length,4);
  for(const {options}of f.tables){
   assert.equal(options.language.search,lang==='en'?'Search:':'Rechercher :');
   assert.match(options.language.info,/_START_/);assert.match(options.language.info,/_END_/);assert.match(options.language.info,/_TOTAL_/);
   assert.equal(options.language.paginate.next,lang==='en'?'Next':'Suivante');
  }
  for(const selector of f.selects)assert.equal(selector.settings.searchPlaceholder,lang==='en'?'Search':'Rechercher');
  assert.deepEqual(f.selects.map(selector=>selector.select),['#culture','#hook','#force_attitude','#startingBonus']);
  const buttons=f.tables.find(table=>table.selector==='#buy_gear').options.layout.topStart.buttons;
  assert.deepEqual(Array.from(buttons,button=>button.text.replace(/^.*<\/i> /,'')),['SWFFG.ItemsWeapons','SWFFG.ItemsArmor','SWFFG.ItemsGear','TYPES.Item.itemattachment','TYPES.Item.itemmodifier'].map(f.i18n.localize));
  const filters=[];
  for (const button of buttons) {
   const set = {attr(){}};
   const group = {active(){return this;},nodes(){return set;},node(){return set;}};
   const dt = {column:()=>({visible(){},search:value=>({draw(){filters.push(value);}})}),columns:{adjust(){}},buttons:()=>group,button:()=>group};
   await button.action(null,dt);
  }
  assert.deepEqual(filters,['weapon','armour','gear','itemattachment','itemmod']);
  assert.deepEqual(Array.from(f.CharacterCreator.TABS.primary.tabs,tab=>tab.id),['background','species','career','specialization','xp_spend','motivation','gear','review']);
  assert.equal(f.i18n.localize(f.CharacterCreator.TABS.primary.tabs[0].label),lang==='en'?'Background and Starting Choices':'Historique et choix de départ');
 });

 test(`${lang}: wizard obligation label is translated separately from its storage key`,async()=>{
  const f=await fixture(lang);f.wizard.tabGroups={primary:'background'};f.wizard.compendiumData={availableBackgrounds:{}};f.wizard.startingBonusForHTML=()=>[];
  const context=await f.wizard._prepareContext();
  assert.equal(context.obligationKey,'morality');assert.equal(context.obligationLabel,lang==='en'?'Morality':'Moralité');
 });

 test(`${lang}: creation guide and acquisition notice preserve escaped names and XP values`,async()=>{
  const i18n=await systemI18n(lang),context=vm.createContext({game:{i18n}});
  const api=(await loadSystemModule('helpers/creation-guide.js',context)).namespace;
  const actor={name:'<R2-D2>',system:{experience:{available:50,total:100}},items:[{name:'<Human>',type:'species'}]};
  const before=JSON.stringify(actor),html=api.creationGuideHTML(actor);
  assert.match(html,/&lt;R2-D2&gt;/);assert.match(html,/&lt;Human&gt;/);assert.doesNotMatch(html,/<R2-D2>|<Human>|\u2014/);
  assert.match(html,lang==='en'?/Available XP: <strong>50<\/strong>/:/XP disponibles : <strong>50<\/strong>/);
  assert.match(html,/20 XP/);assert.match(html,/30 XP/);
  const notice=api.acquisitionNotice(actor,{name:'<Assassin>',type:'specialization'},20);
  assert.match(notice,/&lt;Assassin&gt;/);assert.match(notice,lang==='en'?/Purchase: 20 XP. Available: 50 XP./:/Achat : 20 XP. Disponibles : 50 XP./);
  const blocked=api.acquisitionNotice(actor,{name:'Assassin',type:'specialization'},NaN);
  assert.match(blocked,lang==='en'?/add a career/:/ajoutez une carrière/);
  assert.equal(JSON.stringify(actor),before);
 });
}

test('empty motivation sources offer localized choices for each game and keep configured catalogues', async () => {
  for (const lang of ['fr', 'en']) {
    const {wizard, context} = await fixture(lang);
    let id = 0;
    context.foundry.utils.randomID = () => String(++id);
    wizard.getConfiguredCreationItems = async () => [];
    for (const rules of ['aor', 'eote', 'fad']) {
      wizard.data.selected.rules = rules;
      const choices = await wizard.getAvailableMotivations();
      assert.equal(new Set(choices.map(item => item.system.type)).size, 3);
      assert.equal(new Set(choices.map(item => item.name)).size, choices.length);
      for (const choice of choices) {
        assert.doesNotMatch(choice.name + choice.system.description, /SWFFG\./);
        assert.equal(Boolean(choice.system.metadata), rules === 'fad');
      }
    }
    const source = {uuid: 'Item.world', toAnchor: () => ({outerHTML: 'Link'})};
    wizard.getConfiguredCreationItems = async () => [source];
    assert.deepEqual(Array.from(await wizard.getAvailableMotivations()), [source]);
  }
});

test('Core motivations follow the ruleset, keep custom entries and prefer imported copies', async () => {
  const {wizard, context} = await fixture('fr');
  const id = 'swffg-compendium-bilingual-steelers-core_rule.en-talents';
  const item = (uuid, rules, key) => ({type: 'motivation', uuid,
    flags: {'swffg-compendium-bilingual': {motivationRules: rules, key}},
    toAnchor: () => ({outerHTML: uuid})});
  const custom = item('Item.custom'), copy = item('Item.copy', 'fad', 'motivation.fad.Justice');
  const pack = {visible: true, documentName: 'Item', getDocuments: async () => [
    item('Core.Justice', 'fad', 'motivation.fad.Justice'), item('Core.Free', 'eote', 'motivation.eote.Freedom'),
  ]};
  context.game.packs = new Map([[id, pack]]);
  context.game.items = [custom, copy];
  wizard.getSources = () => [];
  const choices = async () => Array.from(await wizard.getAvailableMotivations(), entry => entry.uuid);
  assert.deepEqual(await choices(), ['Item.copy', 'Item.custom']);
  wizard.data.selected.rules = 'eote';
  wizard.getSources = () => [id, id];
  assert.deepEqual(await choices(), ['Core.Free', 'Item.custom', 'Item.copy']);
  pack.visible = false;
  assert.deepEqual(await choices(), ['Item.custom', 'Item.copy']);
});

test('creation suggestions become independent Foundry items only when chosen', async () => {
  const {wizard, context} = await fixture('fr');
  let serial = 0, created = 0;
  context.foundry.utils.randomID = () => String(++serial);
  context.foundry.utils.deepClone = structuredClone;
  context.Item = class {
    constructor(source) { Object.assign(this, source); this.uuid = 'Item.' + source._id; created++; }
  };
  wizard.getConfiguredCreationItems = async () => [];
  const availableBackgrounds = await wizard.getBackgrounds();
  const startingTraitGroups = await wizard.getStartingTraitGroups();
  wizard.compendiumData.availableMotivations = await wizard.getAvailableMotivations();
  assert.equal(created, 0);

  const controls = new Map(), change = new Map(), click = new Map();
  const section = {
    querySelector(selector) {
      if (!controls.has(selector)) controls.set(selector, {addEventListener() {}});
      return controls.get(selector);
    },
    querySelectorAll: () => [],
  };
  context.$ = () => ({on: (event, selector, handler) => {if (event === 'click') click.set(selector, handler);}});
  wizard.tabGroups = {primary: 'background'};
  wizard.element = {querySelector: () => section};
  wizard.createStepSelect = (_section, id, _selected, handler) => change.set(id, handler);
  wizard.updateCreationSteps = () => {};
  wizard.render = async () => {};
  wizard.showCharacterStatusShim = async () => {};
  await wizard._onRender({availableBackgrounds, startingTraitGroups}, {parts: ['background']});

  const culture = availableBackgrounds.cultures[0], trait = startingTraitGroups[0].items[0];
  change.get('culture')({value: culture.uuid});
  assert.equal(wizard.data.selected.background.culture.uuid, culture.uuid);
  assert.ok(wizard.data.selected.background.culture instanceof context.Item);
  section.querySelector('#starting-trait').value = trait.uuid;
  await click.get('.wizard-add-starting-trait')({});
  wizard.data.selected.obligations[0].system.magnitude = 17;
  assert.equal(trait.system.magnitude, 0);
  section.querySelector('.wizard-add-starting-trait').disabled = false;
  await click.get('.wizard-add-starting-trait')({});
  assert.equal(wizard.data.selected.obligations[1].system.magnitude, 0);

  const motive = wizard.compendiumData.availableMotivations[0];
  await wizard.handleMotivationPurchase({currentTarget: {dataset: {source: motive.uuid}}});
  assert.equal(wizard.data.selected.motivations[0].item.uuid, motive.uuid);
  assert.ok(wizard.data.selected.motivations[0].item instanceof context.Item);
  assert.equal(created, 4);
});

test('creation gear indexes normal items and preserves legacy, translated and purchased documents', async () => {
  const {wizard, context} = await fixture('fr');
  const catalogue = 'swffg-compendium-bilingual-steelers-equipment.en-items';
  const schema = {fields: {price: {required: true}, rarity: {required: true}}};
  context.CONFIG.Item = {dataModels: {gear: {schema}}};
  const make = (id, value, rarity = 1) => ({
    _id: id, uuid: 'Compendium.' + catalogue + '.Item.' + id, type: 'gear', name: id,
    system: {price: {value}, rarity: {value: rarity}},
  });
  const normal = make('normal', 12), restricted = make('restricted', 10), rare = make('rare', 15, 9);
  restricted.system.rarity.isrestricted = true;
  const legacy = make('legacy', '2.5 cr');
  const translated = make('translated', 40);
  translated.system.itemmodifier = [{name: 'Repair', system: {description: 'EN'}}];
  const missing = make('missing', 0);
  delete missing.system.rarity;
  const complete = {...legacy, id: 'legacy', system: {price: {value: 2}, rarity: {value: 1}}};
  const french = {...translated, id: 'translated', system: {...translated.system, itemmodifier: [{name: 'Réparation'}]}};
  const batch = [], indexes = [];
  context.game.packs = new Map([
    [catalogue, {visible: true, documentName: 'Item', collection: catalogue,
      async getIndex({fields}) {indexes.push(...fields); return [normal, legacy, translated, rare, restricted, missing];},
      async getDocuments(query) {batch.push(...query._id__in); return [complete, french];},
    }],
    ['hidden', {visible: false, documentName: 'Item', getIndex() {throw Error('Hidden pack accessed');}}],
  ]);
  context.game.babele = {translatedCompendiumFor: () => ({})};
  context.game.settings.get = (_scope, key) => key === 'maxRarity' ? 5 : false;
  wizard.getSources = () => ['hidden', catalogue];
  const items = await wizard.getItems();
  assert.ok(indexes.includes('system.itemmodifier'));
  assert.ok(indexes.includes('system.rarity'));
  assert.deepEqual(batch, ['legacy', 'translated', 'missing']);
  assert.deepEqual(Array.from(items, item => item._id), ['normal', 'legacy', 'translated']);
  assert.equal(items[0].uuid, normal.uuid);
  assert.equal(items[0].pack, catalogue);
  assert.equal(normal.pack, undefined);
  assert.equal(items[1], complete);
  assert.equal(items[2].system.itemmodifier[0].name, 'Réparation');

  const purchase = {...normal, system: {price: {value: 14}}};
  context.fromUuid = async uuid => {assert.equal(uuid, normal.uuid); return purchase;};
  context.$ = () => ({data: () => normal.uuid});
  wizard.calcCredits = () => ({available: 20});
  wizard.showCharacterStatusShim = async () => {};
  await wizard.handleCreditPurchase({currentTarget: {}});
  assert.equal(wizard.data.purchases.credits[0].item, purchase);
  assert.equal(wizard.data.purchases.credits[0].cost, 14);
});

test('gear table uses plain catalogue data for search and numeric ordering and only draws rich content for display', async () => {
  const {wizard, tables} = await fixture('fr');
  const rendered = [];
  const item = {type: 'weapon', name: 'Pistolet', system: {price: {value: 23}}};
  const row = {item, qualities: [{name: 'Précis', description: 'Un bonus'}]};
  const rows = [row];
  wizard.createGearTable({querySelector: id => id}, {gearCatalogue: rows, availableCredits: 22}, data => {
    rendered.push(data);
    return 'cell';
  });
  const {columns, data, deferRender, searchCols} = tables[0].options;
  assert.equal(data, rows);
  assert.equal(deferRender, true);
  assert.equal(searchCols[0].search, 'weapon');
  const price = {order: 1000, label: '1 000'};
  assert.equal(columns[3].render(price, 'sort'), 1000);
  assert.equal(columns[3].render(price, 'filter'), '1 000');
  assert.equal(columns[2].render(item.name, 'sort', row), item.name);
  assert.equal(columns[2].render(item.name, 'filter', row), item.name);
  assert.equal(columns[11].render(row.qualities, 'filter', row), 'Précis');
  assert.equal(columns[1].render(null, 'filter', row), '');
  assert.equal(rendered.length, 0);
  assert.equal(columns[2].render(item.name, 'display', row), 'cell');
  assert.equal(columns[11].render(row.qualities, 'display', row), 'cell');
  assert.equal(columns[1].render(null, 'display', row), 'cell');
  assert.equal(rendered[0], row);
  assert.equal(rendered[1].qualityList, row.qualities);
  assert.equal(rendered[2].affordable, false);
  assert.equal(rendered[2].item, item);
});

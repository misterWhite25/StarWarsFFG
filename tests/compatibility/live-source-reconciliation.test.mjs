import {systemI18n} from '../system-i18n.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import {loadSystemModule} from '../load-system-module.mjs';

const CORE='swffg-compendium-bilingual-steelers-core_rule';

async function wizardFixture(api) {
  const events=[],errors=[],modules=new Map(),actors=new Map();
  if(api)modules.set(CORE,{api:{species:api}});
  const game={i18n:await systemI18n('fr'),modules,actors,packs:new Map(),items:[],user:{isGM:true,name:'GM'},users:[{isGM:true,active:true}],settings:{get:()=>0},socket:{on(){},emit(){events.push('socket');}}};
  const context=vm.createContext({game,Number,setTimeout,clearTimeout,CONFIG:{logger:{error:(...args)=>errors.push(args)}},Actor:{create:async()=>{events.push('create');return {id:'new'};}},
    fromUuid:async uuid=>({uuid,type:'species',system:{startingXP:100}}),$:value=>({data:()=>value}),
    ui:{notifications:{warn(){},error(){}}},foundry:{applications:{api:{ApplicationV2:class{},HandlebarsApplicationMixin:C=>C},ux:{TextEditor:{enrichHTML:async value=>value}}}}});
  const {CharacterCreator}= (await loadSystemModule('helpers/character-creator.js',context,{
    'items/item-sheet-ffg-v2.js':{ItemSheetFFGV2:class{}},
    'popout-editor.js':{default:class{}},
    'applications/legacy-dialog-v2.js':{LegacyDialogV2:class{}},
    'helpers/effects.js':{default:{}},
    'helpers/actor-helpers.js':{xpLogEarn:async()=>events.push('earn'),xpLogSpend:async()=>events.push('spend')},
    'helpers/dice-helpers.js':{default:{}},
    'actors/actor-sheet-ffg.js':{sortDataBy(){}},
  })).namespace;
  const wizard=new CharacterCreator();
  wizard.render=()=>events.push('wizard-render');
  wizard.close=async()=>{};
  const actor={id:'new',items:[],system:{skills:{}},flags:{},
    async setFlag(scope,key,value){events.push('managed');this.flags[key]=value;},
    getFlag(_scope,key){return this.flags[key];},
    async unsetFlag(scope,key){events.push('unmanaged');delete this.flags[key];},
    async update(){events.push('update');},async createEmbeddedDocuments(){events.push('items');},
    sheet:{render(){events.push('sheet-render');}}};
  actors.set(actor.id,actor);
  return {wizard,game,actor,events,errors,context};
}

test('species discovery adds the installed core pack once and deduplicates document UUIDs',async()=>{
  const {wizard,game}=await wizardFixture();
  const calls=[];
  const item = uuid => ({uuid, type:'species', toAnchor: () => ({outerHTML: uuid})});
  const species=item('Compendium.core.species.human'), world=item('Item.world');
  const pack=(name,items)=>({async getDocuments(){calls.push(name);return items;}});
  game.packs.set('custom',pack('custom',[species,{type:'gear',uuid:'Item.gear'}]));
  game.packs.set(CORE+'.en-species',pack('core',[species,item('Compendium.core.species.twilek')]));
  game.items=[species,world];
  wizard.getSources=()=>[' custom ','custom',CORE+'.en-species','missing',''];
  const available=await wizard.getAvailableSpecies();
  assert.deepEqual(calls,['custom','core']);
  assert.ok(available.every(entry => entry.pill === entry.uuid));
  assert.deepEqual(Array.from(available,item=>item.uuid),[species.uuid,'Compendium.core.species.twilek','Item.world']);
});

test('species choices remain for the same UUID and reset when changing species',async()=>{
  const {wizard}=await wizardFixture();let previews=0;
  wizard.showCharacterStatusShim=async()=>{previews++;};
  wizard.data.selected.species={uuid:'Item.human'};
  wizard.data.selected.speciesStartingChoices={skill:'Charm'};
  wizard._steelersSpeciesStatus={status:'ready'};
  await wizard.handleSpeciesSelect({currentTarget:'Item.human'});
  assert.equal(wizard.data.selected.speciesStartingChoices.skill,'Charm');
  assert.equal(wizard._steelersSpeciesStatus.status,'ready');
  await wizard.handleSpeciesSelect({currentTarget:'Item.droid'});
  assert.deepEqual(Object.keys(wizard.data.selected.speciesStartingChoices),[]);
  assert.equal(wizard._steelersSpeciesStatus,undefined);assert.equal(previews,2);
});

test('species step checks both the navigation button and direct forward actions, never back',async()=>{
  const {wizard}=await wizardFixture();
  const moves=[];
  wizard.tabGroups={primary:'species'};
  wizard.rendered=true;
  wizard.loadStepCatalogue=async step=>moves.push(step);
  const move=direction=>wizard.constructor.moveCreationStep.call(wizard,null,{dataset:{direction}});
  assert.ok(wizard.stepBlockReason('species'));
  await move('forward');
  wizard.data.selected.species={uuid:'Item.human'};
  wizard._previewUpdating=Symbol();
  wizard._steelersSpeciesPreviewPending=true;
  await move('forward');
  wizard._previewUpdating=null;
  wizard._steelersSpeciesPreviewPending=false;
  for(const status of ['choices-required','blocked']){
    wizard._steelersSpeciesStatus={status};
    assert.ok(wizard.stepBlockReason('species'));
    await move('forward');
  }
  await move('back');
  assert.deepEqual(moves,['background']);
  for(const status of ['ready','already-applied','not-applicable']){
    wizard._steelersSpeciesStatus={status};
    assert.equal(wizard.stepBlockReason('species'),null);
    await move('forward');
  }
  assert.deepEqual(moves,['background','career','career','career']);
});

test('a later career or specialization cannot invalidate a non-career grant silently',async()=>{
  const {wizard,context}=await wizardFixture();
  const choices=[{id:'one',filter:'non-career'},{id:'two',filter:'non-career'}];
  context.CONFIG.FFG={skills:{Brawl:{label:'Pugilat'}}};
  wizard.data.selected.species={flags:{'swffg-compendium-bilingual':{startingGrants:{choices}}}};
  wizard.data.selected.speciesStartingChoices={one:'Brawl',two:'Charm'};
  wizard.tempActor={system:{skills:{Brawl:{careerskill:true},Charm:{careerskill:false}}}};
  wizard._steelersSpeciesStatus={status:'blocked'};
  assert.match(wizard.speciesCareerConflict(),/Pugilat/);
  assert.doesNotMatch(wizard.speciesCareerConflict(),/Charm/);
  assert.ok(wizard.stepBlockReason('specialization'));
  wizard._steelersSpeciesStatus={status:'ready'};
  assert.equal(wizard.stepBlockReason('specialization'),null);
});

test('species XP bonus is optional, added once, and must be a safe integer',async()=>{
  const {wizard,game}=await wizardFixture();
  wizard.data.selected.species={system:{startingXP:100}};
  wizard.data.grants.bonus.xp=10;wizard.data.purchases.xp.skills.push({cost:5});
  assert.deepEqual({...wizard.calcXp()},{total:110,available:105});
  game.modules.set(CORE,{api:{species:{wizardXPBonus:()=>15}}});
  assert.deepEqual({...wizard.calcXp()},{total:125,available:120});
  assert.deepEqual({...wizard.calcXp()},{total:125,available:120});
  for(const bonus of [NaN,Infinity,1.5,Number.MAX_SAFE_INTEGER+1]){
    game.modules.get(CORE).api.species.wizardXPBonus=()=>bonus;
    assert.throws(()=>wizard.calcXp(),/Invalid species wizard XP bonus/);
  }
});

test('species preflight can stop final creation before an actor or socket request is created',async()=>{
  const {wizard,game,events}=await wizardFixture({validateWizard:async()=>false});
  Object.assign(wizard.data.selected, {species:{},career:{},specialization:{}});
  assert.equal(await wizard.createActorShim(),false);
  game.user.isGM=false;
  assert.equal(await wizard.createActorShim(),false);
  assert.deepEqual(events,[]);
});

test('a failed species synchronization leaves the wizard editable and records a blocked status',async()=>{
  const error=Error('choices unavailable');
  const {wizard,actor,errors}=await wizardFixture({syncWizardSpecies:async()=>{throw error;}});
  const result=await wizard._syncWizardSpecies(actor);
  assert.equal(result.status,'blocked');assert.equal(result.error,error);
  assert.equal(wizard._steelersSpeciesStatus,result);assert.equal(errors.length,1);
});

test('species preview and final actor stay managed until synchronization has completed',async()=>{
  for(const status of ['ready','choices-required','blocked']){
    const f=await wizardFixture({syncWizardSpecies:async(wizard,actor)=>{assert.equal(actor.flags.speciesWizardManaged,true);f.events.push('sync');return {status};}});
    await f.wizard.showCharacterStatus(f.actor.id);
    assert.equal(f.wizard.tempActor,f.actor);assert.ok(f.events.indexOf('managed')<f.events.indexOf('sync'));
    f.events.length=0;
    const result=await f.wizard.createActor(f.actor.id);
    assert.ok(f.events.indexOf('managed')<f.events.indexOf('sync'));
    if(status==='ready'){
      assert.equal(f.actor.flags.speciesWizardManaged,undefined);
      assert.ok(f.events.indexOf('sync')<f.events.indexOf('earn'));
      assert.ok(f.events.indexOf('spend')<f.events.indexOf('unmanaged'));
      assert.equal(f.events.at(-1),'sheet-render');
    }else{
      assert.equal(result,false);assert.equal(f.actor.flags.speciesWizardManaged,true);
      assert.equal(f.events.includes('sheet-render'),false);assert.equal(f.events.includes('earn'),false);
      assert.equal(f.events.at(-1),'wizard-render');
    }
  }
});

test('the review name applies to the character and token, including drafts created by the GM for a player',async()=>{
  for (const isGM of [true,false]) {
    for (const entered of ['', '   ', '  Kaél "Vif" Naru  ']) {
      const {wizard,game,actor,context}=await wizardFixture();
      game.user.isGM=isGM;
      game.user.id='owner';
      actor.name='Nouveau PJ de GM';
      const updates=[];
      actor.update=async changes=>updates.push(changes);
      const selected=wizard.data.selected;
      Object.assign(selected,{species:{system:{startingXP:100}},career:{},specialization:{},characterName:entered});
      selected.artwork={portrait:'portrait.webp',token:'token.webp'};
      if (isGM) {
        context.Actor.create=async data=>{actor.name=data.name;return actor;};
        await wizard.createActorShim();
        assert.equal(actor.name,entered.trim() || 'Nouveau PJ de GM');
      } else {
        wizard._draftSession='draft';
        Object.assign(actor.flags,{wizardId:'draft',wizardPreviewOwner:game.user.id});
        await wizard._finishCreation(actor.id);
      }
      assert.equal(wizard._completed,true);
      const profile=updates.find(update=>update.img);
      assert.equal(profile.img,'portrait.webp');
      assert.equal(profile['prototypeToken.texture.src'],'token.webp');
      assert.equal(profile['prototypeToken.name'],entered.trim() || undefined);
      assert.equal(profile.name,!isGM && entered.trim() ? entered.trim() : undefined);
    }
  }
});

test('creation preview and final sheet both receive paid trees and motivation documents',async()=>{
  const {wizard,actor}=await wizardFixture();
  const item=(name,type)=>({name,type,uuid:'Item.'+name, toObject(){return {name,type,system:{talents:{},upgrades:{}}};}});
  wizard.data.selected.specialization=item('Primary','specialization');
  wizard.data.selected.motivations.push({item:item('Cause')});
  wizard.data.purchases.xp.specializations.push({item:item('Secondary','specialization'),cost:20});
  wizard.data.purchases.xp.forcePowers.push({item:item('Influence','forcepower'),cost:10});
  const batches=[];
  actor.createEmbeddedDocuments=async(type,documents)=>{
    assert.equal(type,'Item');
    batches.push(Array.from(documents,document=>document.name));
  };
  await wizard.showCharacterStatus(actor.id);
  await wizard.createActor(actor.id);
  const expected=['Primary','Secondary','Influence','Cause'];
  assert.deepEqual(batches.filter(batch=>batch.length),[expected,expected]);
});

test('refunding a Force upgrade keeps other purchases and their XP costs',async()=>{
  const {wizard}=await wizardFixture();
  const power={name:'Influence',uuid:'Item.influence',type:'forcepower',
    toObject(){return {type:this.type,system:{upgrades:{upgrade0:{name:'Upgrade',visible:true,cost:5,islearned:false}}}};}};
  wizard.data.selected.species={system:{startingXP:100}};
  wizard.data.purchases.xp.forcePowers=[{item:power,cost:10}];
  wizard.data.purchases.xp.talents=[{tree:power.uuid,specName:'Influence',key:'upgrade0',cost:5},{specName:'Healer',key:'talent1',cost:15}];
  wizard.showCharacterStatusShim=async()=>{};
  assert.equal(wizard.draftTree(power).system.upgrades.upgrade0.islearned,true);
  await wizard.handleForcePowerTalentPurchase({currentTarget:{dataset:{target:'upgrade0',tree:power.uuid}}});
  assert.equal(wizard.draftTree(power).system.upgrades.upgrade0.islearned,false);
  assert.deepEqual(Array.from(wizard.data.purchases.xp.talents,purchase=>purchase.specName),['Healer']);
  assert.equal(wizard.calcXp().available,75);
});

test('double confirmation creates only one character and failed drafts are removed before retry', async () => {
  for (const fail of ['blocked', 'exception', 'ready']) {
    const {wizard, actor, events} = await wizardFixture({syncWizardSpecies: async () => ({status: fail})});
    Object.assign(wizard.data.selected, {species: {system: {startingXP: 100}}, career: {}, specialization: {}});
    actor.delete = async () => events.push('discard');
    if (fail === 'exception') actor.update = async () => { throw Error('Rejected'); };
    await Promise.all([wizard.createActorShim(), wizard.createActorShim()]);
    assert.equal(events.filter(event => event === 'create').length, 1);
    assert.equal(events.includes('discard'), fail !== 'ready');
    assert.equal(events.includes('sheet-render'), fail === 'ready');
    if (fail !== 'ready') assert.equal(wizard._finalizing, false);
  }
});

test('only the initiating wizard processes an active GM reply once',async()=>{
  const {wizard,game}=await wizardFixture();
  game.user.id='player';
  game.users.activeGM={id:'gm'};
  const created=[];
  wizard.createActor=async id=>{created.push(id);wizard._completed=true;};
  wizard._finalRequest='pending';
  wizard._wizardSession='session';
  const reply={eventType:'pcWizard',event:'createFinalActorResponse',recipient:'player',
    wizardId:'session',requestId:'pending',actorId:'final'};
  for(const [changes,author] of [[{recipient:'another'},'gm'],[{wizardId:'another'},'gm'],
    [{requestId:'stale'},'gm'],[{},'another'],[{},'gm'],[{},'gm']]){
    await wizard._wizardSocketHandler({...reply,...changes},author);
  }
  assert.deepEqual(created,['final']);
});

test('opening a sheet reuses the prepared talents, enriches independent fields together and formats optional credits', async () => {
  const started = [];
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  async function enrich(text) { started.push(text); await gate; return '<p>' + text + '</p>'; }
  const game = {user: {id: 'pc'}, i18n: {lang: 'fr', localize: key => key}, settings: {get: () => false}};
  const context = vm.createContext({game, Hooks: {on() {}, once() {}, off() {}},
    CONFIG: {FFG: {theme: 'starwars', characterCreator: {obligationSubTypes: {}}}},
    foundry: {utils: {deepClone: structuredClone}, appv1: {sheets: {ActorSheet: class {}}},
      applications: {api: {ApplicationV2: class {}, HandlebarsApplicationMixin: Base => Base}, ux: {TextEditor: {enrichHTML: enrich}}}}});
  const unused = {default: class {}};
  const {ActorSheetFFG} = (await loadSystemModule('actors/actor-sheet-ffg.js', context, {
    'data-models/system-data-models.js': {getSystemDataDefaults: () => ({})},
    'applications/legacy-dialog-v2.js': {LegacyDialogV2: class {}}, 'popout-editor.js': {default: {renderDiceImages: enrich}},
    'helpers/dice-helpers.js': {...unused, get_dice_pool() {}}, 'dice/pool.js': {DicePoolFFG: class {}},
    'actors/actor-ffg-options.js': unused, 'importer/import-helpers.js': unused, 'helpers/modifiers.js': unused,
    'helpers/actor-helpers.js': {...unused, xpLogEarn() {}, xpLogSpend() {}}, 'helpers/embeddeditem-helpers.js': unused,
    'helpers/item-pill-hover.js': {itemPillHover() {}},
  })).namespace;
  const actor = {type: 'nemesis', flags: {}, items: [{id: 'm', name: 'Devoir', type: 'motivation', system: {description: 'But'}}],
    talentList: [{name: 'Endurci', rank: 2, source: [{type: 'talent'}, {type: 'specialization'}]}],
    system: {attributes: {}, effects: [], stats: {}, skills: {}, skilltypes: [],
      biography: 'Bio', general: {notes: 'Notes', features: 'Traits'}}, getRollData() {}};
  const sheet = Object.assign(Object.create(ActorSheetFFG.prototype), {actor, object: actor, position: {}, sheetWidth: 700, sheetHeight: 600});
  const pending = sheet.getData();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(started.sort(), ['Bio', 'But', 'Notes', 'Traits']);
  release();
  const first = await pending;
  assert.equal(first.talentList, actor.talentList);
  assert.deepEqual(actor.flags, {});
  assert.equal(first.data.stats.credits, undefined);
  assert.equal(first.itemDescriptions.m, '<p>But</p>');
  assert.equal(first.data.general.enrichedFeatures, '<p>Traits</p>');
  actor.system.stats.credits = {value: 1250};
  assert.equal((await sheet.getData()).data.stats.credits.value, '1,250');
});

test('item creation guard registers once alongside module hooks and allows one minion species',async()=>{
  const source=await readFile(new URL('../../modules/actors/actor-sheet-ffg.js',import.meta.url),'utf8');
  const start=source.search(/    if \((?:Hooks\.events\.preCreateItem === undefined|!ActorSheetFFG.itemCreationGuardRegistered)\) \{/);
  const end=source.indexOf('    if (Hooks.events.preDeleteItem',start);
  const callbacks=[],warnings=[],Hooks={events:{preCreateItem:[()=>{}]},on:(event,fn)=>callbacks.push([event,fn])};
  const register=vm.runInNewContext(`(function(){${source.slice(start,end)}})`,{game:{i18n:await systemI18n('fr')},Hooks,ActorSheetFFG:class{},ui:{notifications:{warn:text=>warnings.push(text)}}});
  const sheet={position:{width:700,height:650}};register.call(sheet);register.call(sheet);
  assert.equal(callbacks.length,1);assert.equal(callbacks[0][0],'preCreateItem');
  const deleted=[],old={id:'old',type:'species',delete:()=>deleted.push('old')};
  const items=[old];items.get=id=>items.find(item=>item.id===id);
  const actor={type:'minion',items},item={id:'new',type:'species',isEmbedded:true,parent:{documentName:'Actor'},actor};
  assert.notEqual(callbacks[0][1](item),false);assert.deepEqual(deleted,['old']);
  item.type='career';assert.equal(callbacks[0][1](item),false);assert.equal(warnings.length,1);
});

test('combat modifier editor enables assignment for the selected scene token only',async()=>{
  const fields=new Map();
  const node=()=>({classList:{remove(){},add(){}},addEventListener(){},replaceChildren(){},
    querySelector(selector){if(!fields.has(selector))fields.set(selector,node());return fields.get(selector);}});
  const root=node();
  const token={uuid:'Scene.scene.Token.chosen',name:'Dodge',actor:{getFlag:()=>[]}};
  const context=vm.createContext({
    structuredClone,document:{createElement:()=>({firstElementChild:root})},
    canvas:{scene:{tokens:[token]}},
    Hooks:{on(){},callAll(){}},
    game:{i18n:await systemI18n('fr'),user:{isGM:true}}
  });
  const api=(await loadSystemModule('helpers/pilotage-mj.js',context)).namespace;
  const editor=api.createPilotageModifierEditor();
  editor.onSelect({token});
  assert.equal(editor.modifierEditor,root);
  assert.equal(fields.get('.pilotage-target-title').textContent,'Dodge');
  assert.equal(fields.get('[data-pilotage-assign]').disabled,false);
  editor.onSelect(null);
  assert.equal(fields.get('[data-pilotage-assign]').disabled,true);
});


test('each game line saves its own starting stat and clears bonuses from the previous line', async () => {
  const {wizard, actor, context} = await wizardFixture();
  const {characterCreator} = (await loadSystemModule('config/ffg-character-creator.js', context)).namespace;
  context.CONFIG.FFG = {characterCreator};
  Object.assign(wizard.data.initial, {duty: 20, obligation: 10, morality: 50});
  const updates = [];
  actor.update = async update => updates.push(update);
  for (const [line, choice, stat, expected, credits, xp] of [
    ['fad', '21_plus_morality', 'morality', 71, 0, 0],
    ['aor', '5xp', 'duty', 15, 0, 5],
    ['eote', '2k_credits', 'obligation', 20, 2500, 0],
  ]) {
    wizard.selectRules(line);
    assert.equal(wizard.calcCredits().available, 0);
    assert.equal(wizard.calcXp().available, 0);
    assert.ok(wizard.startingBonusForHTML().some(option => option.value === choice));
    wizard.selectStartingBonus(choice);
    assert.equal(wizard.calcCredits().available, credits);
    assert.equal(wizard.calcXp().available, xp);
    await wizard.createActor(actor.id);
    assert.equal(updates.findLast(update => update.system)?.system[stat]?.value, expected);
  }
});

test('equipment purchases use the current budget and final confirmation checks it again', async () => {
  const {wizard, context, events} = await wizardFixture();
  Object.assign(wizard.data.selected, {species: {}, career: {}, specialization: {}});
  wizard.data.grants.gm.credits = 500;
  const item = {type: 'gear', system: {price: {value: 300}}};
  context.fromUuid = async () => item;
  wizard.showCharacterStatusShim = async () => {};
  const click = {currentTarget: 'Item.gear'};
  await Promise.all([wizard.handleCreditPurchase(click), wizard.handleCreditPurchase(click)]);
  assert.equal(wizard.data.purchases.credits.length, 1);
  assert.equal(wizard.calcCredits().available, 200);
  item.system.price.value = -10;
  await wizard.handleCreditPurchase(click);
  assert.equal(wizard.calcCredits().available, 200);
  wizard.data.grants.gm.credits = 100;
  assert.equal(await wizard.createActorShim(), false);
  assert.ok(!events.includes('create'));
});

test('two characteristic clicks on the same preview cannot buy rank five twice', async () => {
  const {wizard, context, events} = await wizardFixture();
  Object.assign(wizard.data.selected, {species: {system: {startingXP: 100}}, career: {}, specialization: {}});
  wizard.tempActor = {system: {characteristics: {Brawn: {value: 4}}}};
  wizard.showCharacterStatusShim = async () => {};
  context.$ = dataset => ({data: key => dataset[key]});
  const click = {currentTarget: {target: 'Brawn', direction: 'increase', value: 4}};
  await Promise.all([wizard.handleCharacteristicModify(click), wizard.handleCharacteristicModify(click)]);
  const purchases = wizard.data.purchases.xp.characteristics;
  assert.deepEqual(Array.from(purchases, purchase => purchase.value), [5]);
  assert.equal(wizard.calcXp().available, 50);
  purchases.push({...purchases[0]});
  assert.equal(await wizard.createActorShim(), false);
  assert.ok(!events.includes('create'));
});

test('refunding the last specialization granting a career skill updates its price and remaining XP', async () => {
  const {wizard, actor} = await wizardFixture();
  const specialization = {name: 'Mechanic', type: 'specialization', uuid: 'Item.mechanic', system: {careerSkills: {first: 'Mechanics'}},
    toObject() {return {name: this.name, type: this.type, system: {...this.system, talents: {}}};}};
  wizard.data.selected.species = {system: {startingXP: 100}};
  const xp = wizard.data.purchases.xp;
  xp.specializations.push({item: specialization, cost: 20});
  xp.skills.push({key: 'Mechanics', value: 1, cost: 5});
  actor.system.skills.Mechanics = {rank: 0, careerskill: true};
  actor.createEmbeddedDocuments = async (_type, items) => {
    actor.system.skills.Mechanics.careerskill = items.some(item => item.system.careerSkills?.first === 'Mechanics');
  };
  wizard.showCharacterStatusShim = () => wizard.showCharacterStatus(actor.id);
  assert.equal(wizard.calcXp().available, 75);
  await wizard.removeTreePurchase('specializations', specialization.uuid);
  assert.equal(xp.skills[0].cost, 10);
  assert.equal(wizard.calcXp().available, 90);
});

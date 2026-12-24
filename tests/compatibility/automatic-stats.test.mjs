import {loadActorModule, loadSystemModule} from '../load-system-module.mjs';
import {systemI18n} from '../system-i18n.mjs';
import vm from 'node:vm';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const source = await readFile(new URL('../../modules/helpers/automatic-stats.js', import.meta.url),'utf8');
const {calculateStats, default:AutomaticStats} = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
function fixture() {
 const species={documentName:'Item',type:'species',name:'Humain',system:{attributes:{Wounds:{value:10},Strain:{value:10}}}};
 const armour={documentName:'Item',type:'armour',name:'Armure',system:{soak:{adjusted:3},defence:{adjusted:1},equippable:{equipped:true}}};
 const a={type:'character',flags:{starwarsffg:{automaticStats:{enabled:true,creationBrawn:3,creationWillpower:2}}},
 system:{characteristics:{Brawn:{value:4}},stats:{wounds:{max:99,value:6},strain:{max:99,value:2},soak:{value:99},defence:{melee:99,ranged:99},encumbrance:{max:99,value:11}}},
 items:[species,armour],effects:[],allApplicableEffects(){return this.effects;}};
 return {a,species,armour};
}
const totals = result => Object.fromEntries(result.rows.map(r=>[r.id,r.total]));
async function recalculation() {
  const context = vm.createContext({game: {i18n: await systemI18n('fr')}});
  return (await loadSystemModule('helpers/stat-recalculation.js', context, {
    'helpers/advancement.js': {CREATION_CHARACTERISTIC_MAX: 5},
  })).namespace;
}

test('starting scores use the species, purchased ranks and creation grants without adding later bonuses', async () => {
  const {startingScores} = await recalculation();
  const {a, species} = fixture();
  species.id = 'human';
  Object.assign(species.system.attributes, {Brawn: {value: 2}, Willpower: {value: 2}});
  a.flags.starwarsffg = {};
  a._source = {system: {characteristics: {Brawn: {value: 1}, Willpower: {value: 0}}}};
  a.effects = ['creation', 'progression'].map(phase => ({
    active: true, name: 'attrCharacteristicIncrease',
    parent: {flags: {starwarsffg: {characteristicIncrease: {phase, characteristic: 'Willpower'}}}},
  }));
  const initial = startingScores(a, species);
  assert.equal(initial.Brawn.value, 3);
  assert.equal(initial.Willpower.value, 3);
  assert.equal(initial.Willpower.source, 'Estimated');
  assert.equal(a.flags.starwarsffg.automaticStats, undefined);

  a.flags.starwarsffg.automaticStats = {speciesId: species.id, creationBrawn: 2};
  assert.equal(startingScores(a, species).Brawn.value, 2);
  assert.equal(startingScores(a, species).Brawn.source, 'Saved');
  assert.equal(startingScores(a, species).Willpower.value, 3);
  species.id = 'other';
  assert.equal(startingScores(a, species).Brawn.value, 3);
  delete species.system.attributes.Willpower;
  a._source.system.characteristics.Brawn.value = 4;
  assert.equal(startingScores(a, species).Brawn.value, null);
  assert.equal(startingScores(a, species).Willpower.value, null);
});

test('sheet corner scores share estimates and only persist the edited creation value for the current species', async () => {
  const {startingScoreFields, startingScoreUpdate, startingScores} = await recalculation();
  const {a, species} = fixture();
  species.id = 'human';
  Object.assign(species.system.attributes, {Brawn: {value: 2}, Willpower: {value: 2}});
  a._source = {system: {characteristics: {Brawn: {value: 1}, Willpower: {value: 0}}}};
  a.flags.starwarsffg = {};
  a.isOwner = true;
  const sheet = {actor: a, isEditable: true, _manualEditMode: false};
  const fields = startingScoreFields(sheet);
  assert.deepEqual(Object.keys(fields), ['Brawn', 'Willpower']);
  assert.equal(fields.Brawn.value, 3);
  assert.match(fields.Brawn.tooltip, /seuil de blessures/);
  assert.match(fields.Willpower.tooltip, /seuil de stress/);
  assert.match(fields.Willpower.tooltip, /estimée/);
  assert.equal(startingScoreUpdate(sheet, 'Brawn', 2, 'human'), null);
  sheet._manualEditMode = true;
  assert.equal(startingScoreFields(sheet).Brawn.editable, true);
  assert.deepEqual({...startingScoreUpdate(sheet, 'Brawn', 2, 'human')}, {
    'flags.starwarsffg.automaticStats.creationBrawn': 2,
    'flags.starwarsffg.automaticStats.speciesId': 'human',
  });
  for (const invalid of [0, 6, 2.5, NaN]) assert.equal(startingScoreUpdate(sheet, 'Brawn', invalid, 'human'), null);
  assert.equal(startingScoreUpdate(sheet, 'Agility', 3, 'human'), null);
  assert.equal(startingScoreUpdate(sheet, 'Willpower', 3, 'stale'), null);
  a.isOwner = false;
  assert.equal(startingScoreUpdate(sheet, 'Willpower', 3, 'human'), null);
  a.isOwner = true;
  a.items = [];
  assert.equal(startingScores(a, null).Brawn.value, null);
  assert.equal(startingScoreFields(sheet).Willpower.value, null);
  assert.deepEqual({...startingScoreUpdate(sheet, 'Willpower', 3, '')}, {
    'flags.starwarsffg.automaticStats.creationWillpower': 3,
  });
});

test('manual XP purchases must be active, not refunded, and not later than wizard completion', async () => {
  const {startingScores} = await recalculation();
  const {a, species} = fixture();
  Object.assign(species.system.attributes, {Brawn: {value: 2}, Willpower: {value: 2}});
  a._source = {system: {characteristics: {Brawn: {value: 0}, Willpower: {value: 0}}}};
  const xpLog = ['paid', 'disabled', 'refunded', 'missing'].map(id => ({id, action: 'purchased'}));
  xpLog[2].id = undefined;
  a.flags.starwarsffg = {xpLog};
  a.effects = ['paid', 'disabled', 'refunded', 'unknown'].map(id => ({
    name: 'purchased-' + id, active: id !== 'disabled',
    system: {changes: [{key: 'system.characteristics.Brawn.value', type: 'add', value: 1}]},
  }));
  assert.equal(startingScores(a, species).Brawn.value, 3);
  assert.equal(startingScores(a, species).Willpower.value, 2);
  xpLog.push({action: 'purchased', description: 'Character Creation Changes'});
  assert.equal(startingScores(a, species).Brawn.value, 2);
});

test('recalculation never writes incomplete, ambiguous or unsupported previews', async () => {
  const {previewRecalculation, selectedUpdates} = await recalculation();
  const {a, species} = fixture();
  for (const [brawn, will] of [[undefined, 2], [3, 0], [1.5, 2], [3, 6]]) {
    const plan = previewRecalculation(a, brawn, will);
    assert.ok(plan.errors.length);
    assert.deepEqual(Object.keys(selectedUpdates(plan, new Set(['wounds']))), []);
  }
  a.items.push(species);
  assert.ok(previewRecalculation(a, 3, 2).errors.length);
  a.items.pop();
  a.effects = [{name: 'Formula', active: true, system: {changes: [
    {key: 'system.stats.soak.value', type: 'add', value: '@level'},
  ]}}];
  assert.ok(previewRecalculation(a, 3, 2).errors.length);
});

test('manual recalculation writes only selected verified bases, never worn or temporary bonuses', async () => {
  const {previewRecalculation, selectedUpdates} = await recalculation();
  const {a, species} = fixture();
  species.id = 'human';
  Object.assign(species.system.attributes, {Brawn: {value: 2}, Willpower: {value: 2}});
  a.flags.starwarsffg.automaticStats = {creationBrawn: 3, creationWillpower: 2, speciesId: species.id};
  a._source = {system: {characteristics: {Brawn: {value: 1}}}};
  a.clone = changes => {
    assert.equal(changes['system.stats.wounds.max'], 1);
    assert.equal(changes['system.stats.soak.value'], 1);
    // A module disagrees on defence. Neither the claimed total nor a compensating delta should be saved.
    return {system: {stats: {wounds: {max: 13}, strain: {max: 12}, soak: {value: 7},
      defence: {melee: 3, ranged: 1}, encumbrance: {max: 9}}}};
  };
  const plan = previewRecalculation(a, 3, 2);
  assert.equal(plan.rows.find(row => row.id === 'melee').blocked, true);
  assert.equal(plan.warnings.length, 1);
  assert.deepEqual({...selectedUpdates(plan, new Set(['wounds', 'soak', 'melee']))},
    {'system.stats.wounds.max': 1, 'system.stats.soak.value': 1});
  assert.equal(a.system.stats.wounds.max, 99);
});

test('derives totals from creation history and worn equipment, preserving current damage',()=>{
 const {a}=fixture();AutomaticStats.apply(a);
 assert.equal(a.system.stats.wounds.max,13);assert.equal(a.system.stats.strain.max,12);
 assert.equal(a.system.stats.soak.value,7);assert.equal(a.system.stats.defence.melee,1);
 assert.equal(a.system.stats.encumbrance.max,9);assert.equal(a.system.stats.encumbrance.value,11);
 assert.equal(a.system.stats.wounds.value,6);assert.equal(a.system.stats.strain.value,2);
 const first=JSON.stringify(a.system);AutomaticStats.apply(a);assert.equal(JSON.stringify(a.system),first);
 a.system.characteristics.Brawn.value=5;AutomaticStats.apply(a);
 assert.equal(a.system.stats.wounds.max,13);assert.equal(a.system.stats.soak.value,8);
});
test('creation increases already included in starting scores do not raise thresholds twice', () => {
  const {a} = fixture();
  a.effects = [['Brawn', 'wounds'], ['Willpower', 'strain']].map(([characteristic, stat]) => ({
    active: true, name: 'attrCharacteristicIncrease',
    parent: {documentName: 'Item', type: 'talent', flags: {starwarsffg: {characteristicIncrease: {phase: 'creation', characteristic}}}},
    system: {changes: [{key: 'system.stats.' + stat + '.max', value: 1, type: 'add'}]},
  }));
  const result = totals(calculateStats(a));
  assert.equal(result.wounds, 13);
  assert.equal(result.strain, 12);
});

test('does not double species/armour effects and reacts to unequipping',()=>{
 const {a,species,armour}=fixture();
 a.effects=[species,armour].map(parent=>({active:true,name:'(inherent)',parent,system:{changes:[{key:'system.stats.soak.value',value:3,type:'add'},{key:'system.stats.wounds.max',value:13,type:'add'}]}}));
 assert.equal(totals(calculateStats(a)).soak,7);assert.equal(totals(calculateStats(a)).wounds,13);
 armour.system.equippable.equipped=false;assert.equal(totals(calculateStats(a)).soak,4);
});
test('effects and adjustments apply once and defense is capped',()=>{
 const {a}=fixture();a.effects=[{active:true,name:'Talent',system:{changes:[{key:'system.stats.wounds.max',value:2,type:'add'},{key:'system.stats.defence.melee',value:6,type:'add'}]}}];
 a.flags.starwarsffg.automaticStats.adjustments={wounds:1};
 assert.equal(totals(calculateStats(a)).wounds,16);assert.equal(totals(calculateStats(a)).melee,4);
 a.effects[0].active=false;assert.equal(totals(calculateStats(a)).wounds,14);
});
test('incomplete histories and unsupported effects block activation instead of guessing',()=>{
 const {a}=fixture();delete a.flags.starwarsffg.automaticStats.creationBrawn;
 assert.ok(calculateStats(a).errors.length);AutomaticStats.apply(a);assert.equal(a.system.stats.wounds.max,99);
 a.flags.starwarsffg.automaticStats.creationBrawn=3;a.effects=[{active:true,name:'Formula',system:{changes:[{key:'system.stats.soak.value',value:'@foo',type:'add'}]}}];
 assert.ok(calculateStats(a).errors.some(e=>e.includes('Formula')));
});
test('flags suspect weapon effects and missing talent effects without changing documents',()=>{
 const {a}=fixture();const weapon={documentName:'Item',type:'weapon',name:'Fusil',system:{attributes:{}}};
 a.effects=[{active:true,name:'attr-old',parent:weapon,system:{changes:[{key:'system.stats.wounds.max',type:'add',value:1}]}}];
 a.items.push({type:'talent',name:'Talent',system:{attributes:{foo:{mod:'Strain'}}},effects:[]});
 const before=JSON.stringify(a),result=calculateStats(a);assert.equal(JSON.stringify(a),before);
 assert.equal(totals(result).wounds,14);assert.ok(result.warnings.length>=3);
});

test('jury armour defence affects only the selected direction and automatic recalculation stays repeatable',()=>{
 const {a,armour}=fixture();armour.system.reviewedJuryRigged={effect:'defence-ranged'};
 const first=totals(calculateStats(a));assert.equal(first.melee,1);assert.equal(first.ranged,2);
 AutomaticStats.apply(a);AutomaticStats.apply(a);assert.equal(a.system.stats.defence.ranged,2);
 armour.system.equippable.equipped=false;AutomaticStats.apply(a);assert.equal(a.system.stats.defence.ranged,0);
});

test('automatic encumbrance and soak follow prepared characteristics and keep the carried weight through the final phase', async () => {
  class BaseActor {
    applyActiveEffects(phase) {
      if (phase === 'initial') this.system.characteristics.Brawn.value = 4;
      if (phase === 'final') this.system.characteristics.Brawn.value = 5;
    }
  }
  const context = vm.createContext({Actor:BaseActor, CONFIG:{FFG:{skills:{}}}, game:{
    i18n:{localize:k=>k, format:k=>k}, settings:{get:()=>true},
  }, foundry:{utils:{mergeObject:(a,b)=>Object.assign(a,b)}}});
  const {ActorFFG} = (await loadActorModule(context)).namespace;
  const {a, armour} = fixture();
  const actor = Object.assign(new ActorFFG(), a);
  actor.system.skills = {};
  actor.effects.contents = [];
  armour.system.encumbrance = {value:5};
  for (const item of actor.items) {
    item.effects = {contents:[]};
    item.getEmbeddedCollection = () => [];
  }
  actor.getEmbeddedCollection = () => [];
  actor.applyActiveEffects('initial');
  actor.prepareDerivedData();
  const {encumbrance, soak} = actor.system.stats;
  assert.deepEqual([encumbrance.max, encumbrance.value, soak.value], [9, 2, 7]);
  actor.applyActiveEffects('final');
  assert.deepEqual([encumbrance.max, encumbrance.value, soak.value], [10, 2, 8]);
});

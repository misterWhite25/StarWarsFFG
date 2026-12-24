import { SYSTEM_ID } from "../../modules/system-id.mjs";
import {linkSystemModule} from '../load-system-module.mjs';
import {linkWithSystemLocalization} from '../load-system-module.mjs';
import {loadActorModule,loadSystemModule} from '../load-system-module.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
const read=file=>readFile(new URL('../../modules/'+file,import.meta.url),'utf8');
async function actorClass(){
 const context=vm.createContext({Actor:class {},CONFIG:{FFG:{theme:'starwars'},logger:{error:e=>{throw e;}}}});
 const mod = await loadActorModule(context);return mod.namespace.ActorFFG;
}
test('carried and worn armour counts all copies and respects adjusted zero',async()=>{
 const ActorFFG=await actorClass();const actor=new ActorFFG();actor.system={stats:{encumbrance:{}}};
 const armour={type:'armour',system:{encumbrance:{value:5},quantity:{value:2},equippable:{equipped:true}}};actor.items=[armour];
 actor._calculateDerivedValues(actor);assert.equal(actor.system.stats.encumbrance.value,7);
 armour.system.equippable.equipped=false;actor._calculateDerivedValues(actor);assert.equal(actor.system.stats.encumbrance.value,10);
 armour.system.equippable.equipped=true;armour.system.encumbrance.adjusted=0;actor._calculateDerivedValues(actor);assert.equal(actor.system.stats.encumbrance.value,0);
 armour.system.quantity.value=0;delete armour.system.encumbrance.adjusted;actor._calculateDerivedValues(actor);assert.equal(actor.system.stats.encumbrance.value,0);
 actor.items=[{type:'gear',system:{encumbrance:{value:4,adjusted:2},quantity:{value:3}}}];actor._calculateDerivedValues(actor);assert.equal(actor.system.stats.encumbrance.value,6);
 actor.items=[{type:'shipattachment',system:{encumbrance:{value:5,adjusted:0},quantity:{value:1}}}];actor._calculateDerivedValues(actor);assert.equal(actor.system.stats.encumbrance.value,5);
});
test('minions fall only above each threshold and incomplete groups stay finite',async()=>{
 const ActorFFG=await actorClass();const actor=new ActorFFG();actor.items=[];
 actor.system={unit_wounds:{value:5},quantity:{max:3},stats:{wounds:{value:5}},skills:{Ranged:{groupskill:true}}};
 actor._prepareMinionData(actor);assert.equal(actor.system.quantity.value,3);assert.equal(actor.system.skills.Ranged.rank,2);
 actor.system.stats.wounds.value=6;actor._prepareMinionData(actor);assert.equal(actor.system.quantity.value,2);assert.equal(actor.system.skills.Ranged.rank,1);
 actor.system.stats.wounds.value=16;actor._prepareMinionData(actor);assert.equal(actor.system.quantity.value,0);assert.equal(actor.system.skills.Ranged.rank,0);assert.equal(actor.system.stats.woundsOverThreshold,1);
 actor.system.unit_wounds.value=0;actor.system.stats.wounds.value=1;actor._prepareMinionData(actor);assert.equal(Number.isFinite(actor.system.quantity.value),true);
});
test('skill and situational setback removals add together',async()=>{
 const actor={system:{skills:{Pilot:{rank:2,characteristic:'Agility',remsetback:1}},characteristics:{Agility:{value:3}}}};
 const context=vm.createContext({game:{actors:{get:()=>actor},i18n:{localize:s=>s}},CONFIG:{logger:{debug(){}},FFG:{skills:{Pilot:{label:'Pilot'}}}}});
 const core=new vm.SourceTextModule(await read('helpers/pilotage-core.js'),{context});await linkSystemModule(core, ()=>{});await core.evaluate();
 const vitality=new vm.SourceTextModule(await read('helpers/pilotage-vitality.js'),{context});await linkSystemModule(vitality, ()=>{});await vitality.evaluate();
 const pilotage=new vm.SourceTextModule(await read('helpers/pilotage-mj.js'),{context});await linkSystemModule(pilotage, spec=>spec.includes('pilotage-assets')||spec.includes('pilotage-tabs')?new vm.SyntheticModule([spec.includes('pilotage-assets')?'setupPilotageAssets':'setupPilotageTabs'],function(){this.setExport(spec.includes('pilotage-assets')?'setupPilotageAssets':'setupPilotageTabs',()=>{});},{context}):spec.includes('vitality')?vitality:core);await pilotage.evaluate();
 const gm=new vm.SourceTextModule(await read('helpers/gm-difficulty.js'),{context});await linkSystemModule(gm, ()=>pilotage);await gm.evaluate();
 const removal=new vm.SourceTextModule(await read('helpers/setback-removal.mjs'),{context});await linkSystemModule(removal, ()=>{});await removal.evaluate();
 const pool=new vm.SourceTextModule(await read('dice/pool.js'),{context});await linkSystemModule(pool, spec=>spec.includes('setback-removal')?removal:gm);await pool.evaluate();
 const selection=new vm.SourceTextModule(await read('helpers/weapon-selection.js'),{context});await linkSystemModule(selection, ()=>{});await selection.evaluate();
 const targetStart=await loadSystemModule('helpers/roll-target-start.mjs',context),groups=await loadSystemModule('helpers/vehicle-minion-group.mjs',context);
 const crew=new vm.SyntheticModule(['resolveCrewActor','integratedCrewVehicle','integratedCrewGroupSignature'],function(){this.setExport('resolveCrewActor',id=>context.game.actors.get(id));this.setExport('integratedCrewVehicle',()=>null);this.setExport('integratedCrewGroupSignature',()=>null);},{context});
 const superior=await loadSystemModule('helpers/superior-kit.mjs',context);
 const rollContextModule=await loadSystemModule('helpers/roll-context.mjs',context);
 const mod=new vm.SourceTextModule(await read('helpers/dice-helpers.js'),{context});
 await linkWithSystemLocalization(mod, context, spec=>spec.includes('superior-kit')?superior:spec.includes('roll-context')?rollContextModule:spec.includes('integrated-crew')?crew:spec.includes('vehicle-minion-group')?groups:spec.includes('roll-target-start')?targetStart:spec.includes('ground-movement-state')?new vm.SyntheticModule(['groundAttackDifficulty','groundAttackRange'],function(){this.setExport('groundAttackDifficulty',()=>undefined);this.setExport('groundAttackRange',()=>null);},{context}):spec.includes('weapon-selection')?selection:spec.endsWith('/pool.js')?pool:new vm.SyntheticModule(['default'],function(){this.setExport('default',class {});},{context}));await mod.evaluate();
 const result=mod.namespace.get_dice_pool('actor','Pilot',new pool.namespace.DicePoolFFG({remsetback:2,difficulty:1,challenge:2}));
 assert.equal(result.remsetback,3);assert.equal(result.ability,1);assert.equal(result.proficiency,2);assert.equal(result.challenge,2);
});

test('skill sources ignore removed skills and disabled effects and preserve imported names and custom skills', async () => {
  const context = vm.createContext({Actor:class {}});
  const mod = await loadSystemModule('actors/actor-ffg.js', context, {
    'helpers/modifiers.js': {default:{getModTypeByModPath:key => key.split('.').at(-1)}},
  });
  const actor = new mod.namespace.ActorFFG();
  const changes = (...keys) => ({changes:keys.map(key => ({key:'system.skills.' + key, value:1}))});
  actor.system = {skills:{Astrogation:{}, customSkill:{}}};
  actor.getEmbeddedCollection = () => [
    {name:'purchased-1', system:changes('astrogation.rank', 'obsolete.rank')},
    {name:'Inactive', disabled:true, system:changes('Astrogation.rank')},
  ];
  actor.items = [
    {name:'Tool', type:'gear', getEmbeddedCollection:() => [{system:changes('customSkill.boost')}]},
    {flags:{[SYSTEM_ID]:{inventoryLocation:'possession'}}, getEmbeddedCollection:assert.fail},
  ];
  actor._prepareSources(actor);
  assert.deepEqual(Array.from(actor.system.skills.Astrogation.ranksource, s => s.type), ['XP Purchase']);
  assert.deepEqual(Array.from(actor.system.skills.customSkill.boostsource, s => [s.name, s.type]), [['gear','Tool']]);
});

test('encumbrance is calculated once when either automatic stats or the global setting requires it', async () => {
  let globalEnabled = false;
  const context = vm.createContext({Actor:class {}, CONFIG:{FFG:{skills:{}}}, game:{
    i18n:{localize:key=>key}, settings:{get:()=>globalEnabled},
  }, foundry:{utils:{mergeObject:(a,b)=>Object.assign(a,b)}}});
  const mod = await loadSystemModule('actors/actor-ffg.js', context, {
    'helpers/modifiers.js': {default:class {}}, 'helpers/automatic-stats.js': {default:{apply(){}}},
  });
  const actor = new mod.namespace.ActorFFG();
  Object.assign(actor, {type:'character', items:[], effects:{contents:[]},
    system:{skills:{}, characteristics:{}, stats:{wounds:{}, strain:{}}}, getEmbeddedCollection:()=>[]});
  let passes;
  actor._calculateDerivedValues = () => {passes++;};
  for (const automatic of [false, true]) {
    actor.flags = {[SYSTEM_ID]:{automaticStats:{enabled:automatic}}};
    for (globalEnabled of [false, true]) {
      passes = 0;
      actor.prepareDerivedData();
      assert.equal(passes, Number(automatic || globalEnabled));
    }
  }
});

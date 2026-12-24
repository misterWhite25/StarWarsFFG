import { SYSTEM_ID } from "../../modules/system-id.mjs";
import {loadSystemModule} from '../load-system-module.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';

function loadCrew(context) {
  context.structuredClone = structuredClone;
  return loadSystemModule('helpers/crew.js', context, {
    'data-models/system-data-models.js':{getSystemDataDefaults:()=>({})},
    'helpers/dice-helpers.js': {default: {}, get_dice_pool: (_id, skill, pool) => Object.assign(pool, {skill})},
    'dice/pool.js': {DicePoolFFG: class {
      constructor(data) { Object.assign(this, data); }
      upgradeDifficulty(times) { assert.equal(times, 0); }
    }}
  });
}

test('pilot uses current speed, rounded silhouette, handling and the appropriate skill', async () => {
  let vehicle={system:{stats:{speed:{value:3,max:6},silhouette:{value:4},handling:{value:-2}},spaceShip:true}};
  const context=vm.createContext({foundry:{applications:{api:{}}},game:{actors:{get:()=>vehicle},settings:{get:()=> 'starwars'}}});
  const mod = await loadCrew(context);
  const {buildPilotRoll,getPilotDifficulty}=mod.namespace;
  let pool=await buildPilotRoll('ship','pilot');
  assert.equal(pool.difficulty,1);assert.equal(pool.challenge,2);assert.equal(pool.setback,2);assert.equal(pool.skill,'Piloting: Space');
  vehicle.system.stats.speed.value=0;
  pool=await buildPilotRoll('ship','pilot');assert.equal(pool.difficulty,2);assert.equal(pool.challenge,0);
  vehicle.system.stats.speed.value=1;vehicle.system.stats.silhouette.value=5;
  pool=await buildPilotRoll('ship','pilot');assert.equal(pool.difficulty,2);assert.equal(pool.challenge,1);
  vehicle.system.spaceShip=false;vehicle.system.stats.handling.value=1;
  pool=await buildPilotRoll(vehicle,'pilot',3);assert.equal(pool.difficulty,3);assert.equal(pool.challenge,undefined);assert.equal(pool.boost,1);assert.equal(pool.skill,'Piloting: Planetary');
  assert.equal(getPilotDifficulty({}).difficulty,0);
});

test('ship weapons restrict stations independently of skill and deduplicate crew', async () => {
  const context=vm.createContext({foundry:{applications:{api:{}}}});
  const mod = await loadCrew(context);
  const {canCrewUseWeapon,weaponCrewCandidates}=mod.namespace;
  const weapon={id:'gun',type:'shipweapon',flags:{[SYSTEM_ID]:{weaponCrew:{pilot:true,copilot:true,gunner:false}}}};
  const crew=[{actor_id:'p',role:'Pilot'},{actor_id:'c',role:'Co-Pilote'},{actor_id:'g',role:'Artilleur'},{actor_id:'p',role:'Co-Pilot'}];
  const skillRoles=[{role_name:'Artilleur'}];
  assert.deepEqual(Array.from(weaponCrewCandidates(weapon,crew,skillRoles),c=>c.actor_id),['p','c']);
  assert.equal(canCrewUseWeapon(weapon,'Pilote'),true);
  assert.equal(canCrewUseWeapon(weapon,'Gunner'),false);
  assert.equal(canCrewUseWeapon(weapon,'Engineer'),false);
  weapon.flags[SYSTEM_ID].weaponCrew={gunner:true};
  crew[2].weapon_id='gun';
  assert.deepEqual(Array.from(weaponCrewCandidates(weapon,crew,skillRoles),c=>c.actor_id),['g']);
  assert.equal(canCrewUseWeapon(weapon,'Gunner'),true);
  assert.equal(weaponCrewCandidates(weapon,[],skillRoles).length,0);
  delete crew[2].weapon_id;
  for(const legacy of [{},{flags:{[SYSTEM_ID]:{weaponCrew:{pilot:false,copilot:false,gunner:false}}}}]) {
    assert.equal(canCrewUseWeapon(legacy,'Custom station'),true);
    assert.deepEqual(Array.from(weaponCrewCandidates(legacy,crew,skillRoles),c=>c.actor_id),['g']);
  }
});

test('an old crew can fire its available station without first saving a reassignment', async () => {
  const context = vm.createContext({foundry: {applications: {api: {}}}});
  const {weaponCrewCandidates} = (await loadCrew(context)).namespace;
  const {vehicleCrew} = (await loadSystemModule('helpers/crew-gunners.mjs', context)).namespace;
  const guns = ['left', 'right'].map(id => ({id, type:'shipweapon', flags:{[SYSTEM_ID]:{weaponCrew:{gunner:true}}}}));
  const original = [{actor_id:'a',role:'Gunner'}, {actor_id:'b',role:'Artilleur',weapon_id:'left'}];
  const crew = vehicleCrew({items:guns, getFlag:()=>original});
  assert.deepEqual(Array.from(weaponCrewCandidates(guns[0], crew), c => c.actor_id), ['b']);
  assert.deepEqual(Array.from(weaponCrewCandidates(guns[1], crew), c => c.actor_id), ['a']);
  assert.equal(original[0].weapon_id, undefined);
});

test('removing a crew member while an assignment is pending preserves both edits', async () => {
  const context = vm.createContext({foundry:{applications:{api:{}}},CONFIG:{logger:{debug(){}}}});
  const member = {id:'g', name:'Gunner', link:'Gunner'};
  const actors=[member];actors.get=id=>actors.find(actor=>actor.id===id);
  context.game = {actors, settings:{get:()=>[]}};
  context.foundry.applications.ux = {TextEditor:{enrichHTML:async text=>text}};
  const {deregister_crew, updateRoles} = (await loadCrew(context)).namespace;
  const roster = [{actor_id:'p',role:'Pilot'}];
  const ship = {uuid:'Actor.ship', getFlag:()=>roster, async setFlag(_s,_k,entries){roster.splice(0,roster.length,...entries);},
    async unsetFlag(){roster.length=0;}};
  await Promise.all([updateRoles(ship, 'g', ['Engineer']), deregister_crew(ship, 'p', 'Pilot')]);
  assert.deepEqual(roster.map(entry => entry.actor_id), ['g']);
});

async function loadCrewActorSheet(context, dice) {
  const unused = {default: class {}};
  return loadSystemModule('actors/actor-sheet-ffg.js', context, {
    'data-models/system-data-models.js':{getSystemDataDefaults:()=>({})},
    'applications/legacy-dialog-v2.js':{LegacyDialogV2:class{}}, 'popout-editor.js':unused,
    'helpers/dice-helpers.js':dice,
    'dice/pool.js':{DicePoolFFG:class{constructor(data){Object.assign(this,data);}}},
    'actors/actor-ffg-options.js':unused, 'importer/import-helpers.js':unused, 'helpers/modifiers.js':unused,
    'helpers/actor-helpers.js':{...unused,xpLogEarn(){},xpLogSpend(){}}, 'helpers/embeddeditem-helpers.js':unused,
    'helpers/effects.js':{default:{transformEffects: effect => effect}}, 'helpers/item-pill-hover.js':{itemPillHover(){}}
  });
}

test('the crew sheet rolls the assigned weapon with its malfunction setback and current gunner', async () => {
  const member = {actor_id:'a',role:'Gunner'};
  const gun = {type:'shipweapon',id:'laser',flags:{[SYSTEM_ID]:{weaponCrew:{gunner:true}}}};
  const malfunction = {id:'fault',mechanics:{target:'weapon',targetId:'laser',setback:2}};
  const ship = {type:'vehicle',name:'Transport',img:'ship.webp',items:[gun],
    getFlag:(_s,key)=>key==='crew'?[member]:key==='vehicleMalfunctions'?[malfunction]:undefined};
  const calls = [], warnings = [], poolActors = [];
  const crewSheet = {getData:async()=>assert.fail('A gunnery roll must not prepare a crew sheet')};
  const crewActor = {documentName:'Actor',id:'a',uuid:'Actor.a',sheet:crewSheet};
  const actors = [ship,crewActor];actors.get=id=>actors.find(actor=>actor.id===id);
  const context = vm.createContext({structuredClone, Hooks:{on(){},off(){},once(){}}, game:{actors,user:{isGM:true},
    settings:{get:()=>[]},i18n:{localize:key=>key}},foundry:{appv1:{sheets:{ActorSheet:class{}}},applications:{api:{ApplicationV2:class{},HandlebarsApplicationMixin:Base=>Base}}},
    ui:{notifications:{warn:key=>warnings.push(key)}}});
  const mod = await loadCrewActorSheet(context, {
    default:{getModifiers:async p=>p,displayRollDialog:(...args)=>calls.push(args)},
    get_dice_pool:(actor,_skill,p)=>{poolActors.push(actor);return p;},
  });
  const roll = mod.namespace.ActorSheetFFG.prototype.vehicleCrewGunneryRoll.bind({actor:ship},gun,'Gunnery',member);
  await roll();
  assert.equal(calls.length,1);
  assert.equal(calls[0][0].document,crewActor);
  assert.equal(calls[0][0].documentUuid,'Actor.a');
  assert.equal(calls[0][0].actor._id,'a');
  assert.equal(poolActors[0],crewActor);
  assert.equal(calls[0][1].setback,2);
  assert.equal(calls[0][4],gun);
  assert.equal(calls[0][8].crew.role,'Gunner');
  assert.equal(calls[0][8].crew.name,'Transport');
  malfunction.mechanics.weaponOff = true;
  await roll();
  assert.equal(calls.length,1);
  assert.equal(warnings.length,1);

  // A PNJ gunner is a skill account on the ship, with no world Actor or sheet document.
  malfunction.mechanics.weaponOff = false;
  actors.splice(1);
  ship.id='ship';ship.uuid='Actor.ship';
  ship.flags={[SYSTEM_ID]:{npcVehicle:{version:1,type:'rival',stations:{a:{
    id:'a',name:'Artilleur',kind:'gunner',station:'laser',skills:{Gunnery:{ability:3,rank:2}}
  }}}}};
  const original=JSON.stringify(member);
  await roll();
  assert.equal(calls.length,2);
  const data=calls[1][0];
  assert.equal(data.document._npcStation.id,'a');
  assert.equal(data.documentUuid,'Actor.ship.NpcStation.a');
  assert.equal(poolActors[1],data.document);
  assert.equal(data.document.system.skills.Gunnery.rank,2);
  assert.equal(calls[1][4],gun);
  assert.equal(calls[1][1].setback,2);
  assert.equal(JSON.stringify(member),original);
  assert.equal(warnings.length,1);
  assert.equal(actors.length,1);
  context.game.user.isGM=false;
  await roll();
  assert.equal(calls.length,2);
  assert.equal(warnings.at(-1),'SWFFG.WeaponCrew.NoCrew');
});

test('viewing a ship retains crew whose token cannot be resolved by this client', async () => {
  const crew = [{actor_id:'guest', actor_name:'Pilot', role:'Pilot', tokenUuid:'Scene.other.Token.guest'}];
  let writes = 0;
  const actor = {type:'vehicle', items:[], getRollData(){}, system:{attributes:{}, effects:[]},
    getFlag:(_scope,key) => key === 'crew' ? crew : undefined,
    setFlag(){writes++;}, unsetFlag(){writes++;}};
  const context = vm.createContext({structuredClone, Hooks:{on(){}, off(){}, once(){}}, CONFIG:{FFG:{sheets:{defaultWidth:{}, defaultHeight:{}}}},
    game:{settings:{get:()=>false}, i18n:{localize:key=>key}},
    foundry:{utils:{deepClone:structuredClone}, appv1:{sheets:{ActorSheet:class{}}},
      applications:{api:{ApplicationV2:class{}, HandlebarsApplicationMixin:Base=>Base}}}});
  const mod = await loadCrewActorSheet(context, {default:{}, get_dice_pool:assert.fail});
  const sheet = Object.create(mod.namespace.ActorSheetFFG.prototype);
  Object.assign(sheet, {actor, object:actor, position:{}});
  const data = await sheet.getData({});
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(writes, 0);
  assert.equal(data.crew[0].name, 'Pilot');
  assert.equal(data.crew[0].roll, 'N/A');
});

import { SYSTEM_ID } from "../../modules/system-id.mjs";
import {linkSystemModule} from '../load-system-module.mjs';
import {systemI18n} from '../system-i18n.mjs';
const frI18n=await systemI18n('fr');
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
const read=file=>readFile(new URL('../../modules/'+file,import.meta.url),'utf8');
async function load(lang='fr'){const context=vm.createContext({game:{i18n:await systemI18n(lang)}});const m=new vm.SourceTextModule(await read('helpers/weapon-selection.js'),{context});await linkSystemModule(m, ()=>{});await m.evaluate();return m.namespace;}

test('weapon choice survives reopening, remains per actor and skill, and recalculates current modifiers',async()=>{
 const api=await load(), flags=new Map();
 const gun={id:'gun',type:'weapon',system:{skill:{value:'Ranged: Light'},boost:2}};
 const saber={id:'saber',type:'weapon',system:{skill:{value:'Lightsaber'}}};
 const actor={isOwner:true,items:{contents:[gun,saber]},getFlag:(_s,k)=>flags.get(k),setFlag:async(_s,k,v)=>flags.set(k,v)};
 const context={actor,skillKey:'Ranged: Light',makePool:async item=>({boost:item.system.boost})};
 const original={boost:0};
 await api.rememberWeapon(actor,'Ranged: Light',gun);
 await api.rememberWeapon(actor,'Lightsaber',saber);
 gun.system.boost=3;
 const prepared=await api.prepareRememberedWeapon(context,{},original);
 assert.equal(prepared.item,gun);assert.equal(prepared.pool.boost,3);assert.equal(original.boost,0);
 assert.equal(api.rememberedWeapon(actor,'Lightsaber'),saber);
 assert.equal(api.rememberedWeapon({...actor,getFlag:()=>undefined},'Ranged: Light'),null);
 const second={id:'other',type:'weapon',system:{skill:{value:'Ranged: Light'}}};actor.items.contents.push(second);
 const direct=await api.prepareRememberedWeapon(context,second,original);
 assert.equal(direct.item,second);assert.equal(direct.pool,original);assert.equal(api.rememberedWeapon(actor,'Ranged: Light'),second);
});

test('no weapon is remembered too, deleted or incompatible weapons are ignored, readers cannot save',async()=>{
 const api=await load(), flags=new Map();let writes=0;
 const gun={id:'gun',type:'weapon',system:{skill:{value:'Ranged: Light'}}};
 const actor={isOwner:true,items:{contents:[gun]},getFlag:(_s,k)=>flags.get(k),setFlag:async(_s,k,v)=>{writes++;flags.set(k,v);}};
 await api.rememberWeapon(actor,'Ranged: Light',gun);await api.rememberWeapon(actor,'Ranged: Light',gun);assert.equal(writes,1);
 gun.system.skill.value='Melee';assert.equal(api.rememberedWeapon(actor,'Ranged: Light'),null);gun.system.skill.value='Ranged: Light';
 actor.items.contents=[];assert.equal(api.rememberedWeapon(actor,'Ranged: Light'),null);actor.items.contents=[gun];
 await api.rememberWeapon(actor,'Ranged: Light',null);assert.equal(api.rememberedWeapon(actor,'Ranged: Light'),null);
 actor.isOwner=false;await api.rememberWeapon(actor,'Ranged: Light',gun);assert.equal(writes,2);
 const pool={boost:0};const context={actor,skillKey:'Ranged: Light',makePool:()=>{throw Error('should not calculate without a weapon');}};
 assert.equal((await api.prepareRememberedWeapon(context,{},pool)).pool,pool);
 assert.equal((await api.prepareRememberedWeapon(null,{},pool)).pool,pool);
});
test('skill rolls prefer equipped memory, then the first usable equipped match without writing flags',async()=>{
 const api=await load(), skillKey='Ranged: Light';
 const weapon=id=>({id,type:'weapon',system:{skill:{value:skillKey},equippable:{equipped:true}}});
 const [stored,other,unequipped,empty,broken,first,last]=['stored','other','unequipped','empty','broken','first','last'].map(weapon);
 stored.flags={[SYSTEM_ID]:{inventoryLocation:'possession'}};
 other.system.skill.value='Melee';
 unequipped.system.equippable.equipped=false;
 empty.getFlag=()=>true;
 empty.system.ammo={value:0};
 let memory;
 const actor={items:{contents:[stored,other,unequipped,empty,broken,first,last]},getFlag:()=>memory,
   isOwner:true,setFlag:()=>assert.fail('automatic selection must not write memory')};
 const pool={boost:0}, context={actor,skillKey,makePool:async item=>({weapon:item.id})};
 const prepare=()=>api.prepareRememberedWeapon(context,{},pool,item=>item!==broken);
 assert.equal((await prepare()).pool.weapon,first.id);
 memory=last.id;
 assert.equal((await prepare()).item,last);
 last.system.equippable.equipped=false;
 assert.equal((await prepare()).item,first);
 memory=empty.id;
 assert.equal((await prepare()).item,first);
 memory='deleted';
 assert.equal((await prepare()).item,first);
 first.system.equippable.equipped=false;
 assert.equal((await prepare()).pool,pool);
});

test('weapon selector includes Gunnery and matches owned weapons by skill',async()=>{
 const api=await load();
 for(const key of ['Lightsaber','Melee','Ranged: Light','Ranged: Heavy'])assert.equal(api.supportsWeaponSelection(key),true);
 assert.equal(api.supportsWeaponSelection('Gunnery'),true);assert.equal(api.supportsWeaponSelection('Brawl'),true);
 const gun={id:'gun',type:'weapon',system:{skill:{value:'Ranged: Light'}}};
 const actor={items:{contents:[gun,{type:'weapon',system:{skill:{value:'Melee'}}},{type:'gear',system:{skill:{value:'Ranged: Light'}}}]}};
 assert.equal(api.matchingWeapons(actor,'Ranged: Light').length,1);assert.equal(api.matchingWeapons(actor,'Ranged: Light')[0],gun);
});
test('switching weapons replaces modifiers without accumulating and retains manual dice',async()=>{
 const api=await load(),base={ability:2,proficiency:1,boost:0,setback:0,difficulty:2,advantage:0};
 const gun={...base,boost:2,setback:1},other={...base,boost:1};
 let current={...base,boost:1,difficulty:3}; // manual Boost / difficulty, or accepted aid
 current=api.replaceWeaponPool(current,base,gun);assert.equal(current.boost,3);assert.equal(current.difficulty,3);
 current=api.replaceWeaponPool(current,gun,other);assert.equal(current.boost,2);assert.equal(current.setback,0);
 current=api.replaceWeaponPool(current,other,base);assert.equal(current.boost,1);assert.equal(current.difficulty,3);
 current=api.replaceWeaponPool(current,base,gun);assert.equal(current.boost,3);
});

test('Accurate grants its rank in Boost dice without duplicating configured modifiers',async()=>{
 const api=await load();const q={name:'Accurate Quality',system:{rank:2}};
 assert.equal(api.missingAccurateBoost(q),2);
 assert.equal(api.missingAccurateBoost(q,2),0);
 assert.equal(api.missingAccurateBoost(q,1),1);
 assert.equal(api.missingAccurateBoost({...q,name:'Inaccurate Quality'}),0);
 assert.equal(api.missingAccurateBoost({name:'Précision',system:{rank_current:0,rank:2}}),0);
});

test('quality labels translate and distinguish active, passive and pre-shot settings',async()=>{
 const api=await load();const q=name=>({name,system:{rank:1}});
 assert.equal(api.describeWeaponQuality(q('Accurate Quality'),'fr'),'Précision 1 (passif)');
 assert.equal(api.describeWeaponQuality(q('Auto-Fire Quality'),'fr'),'Tir automatique 1 (choix avant le jet, déclenché après)');
 assert.match(api.describeWeaponQuality(q('Stun Setting Quality'),'fr'),/Réglage étourdissant 1 \(passif/);
 assert.match(api.describeWeaponQuality(q('Stun Quality'),'fr'),/déclenché/);
 assert.match(api.describeWeaponQuality(q('May Select Additional Jury Rigged Option Mod'),'fr'),/modification passive/);
 assert.match(api.describeWeaponQuality(q('Custom quality'),'fr'),/type non identifié/);
 assert.match((await load('en')).describeWeaponQuality(q('Accurate Quality'),'en'),/accurate 1 \(passive\)/);
});

test('Auto-fire choice recognizes imports and adds just one Difficulty die without changing Challenge dice',async()=>{
 const api=await load();
 for(const name of ['Auto-fire Quality 1','Auto Fire Quality','Automatique','Tir automatique'])assert.equal(api.hasAutoFire({system:{itemmodifier:[{name}]}}),true);
 assert.equal(api.hasAutoFire({system:{itemmodifier:[{name:'Stun Setting Quality'}]}}),false);
 assert.equal(api.hasAutoFire(null),false);
 const pool={difficulty:2,challenge:1,boost:3};
 api.setAutoFirePool(pool,false,true);assert.equal(pool.difficulty,3);assert.equal(pool.challenge,1);
 api.setAutoFirePool(pool,true,true);assert.equal(pool.difficulty,3);
 pool.difficulty++;api.setAutoFirePool(pool,true,false);assert.equal(pool.difficulty,3);assert.equal(pool.boost,3);
});

test('chat quality names translate without changing names used for import lookup',async()=>{
 const api=await load();
 assert.equal(api.weaponQualityName('Auto-Fire Quality','fr'),'Tir automatique');
 assert.equal(api.weaponQualityName('Stun Setting Quality','fr'),'Réglage étourdissant');
 assert.equal(api.weaponQualityName('Auto-Fire Quality 1','fr'),'Tir automatique');
 assert.equal((await load('en')).weaponQualityName('Réglage étourdissant','en'),'stun setting');
 assert.equal(api.weaponQualityName('Custom quality','fr'),'Custom quality');
});

test('vehicle spending context distinguishes Gunnery weapon scale and recognizes piloting labels',async()=>{
 const api=await load();
 for(const skill of ['Piloting: Planetary','Piloting: Space','SWFFG.SkillsNamePilotingSpace','Pilotage : Planétaire'])assert.equal(api.combatModeForRoll(skill,{}),'vehicle');
 assert.equal(api.combatModeForRoll('SWFFG.SkillsNameGunnery',{type:'weapon'}),'personal');
 assert.equal(api.combatModeForRoll('Gunnery',{type:'shipweapon'}),'vehicle');
 assert.equal(api.combatModeForRoll('Gunnery',{crew:{crew_card:true}}),'vehicle');
 assert.equal(api.combatModeForRoll('Gunnery',{type:'weapon'},'vehicle'),'vehicle');
 assert.equal(api.combatModeForRoll('Gunnery',{type:'shipweapon'},'personal'),'personal');
});

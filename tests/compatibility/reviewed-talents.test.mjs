import { SYSTEM_ID } from "../../modules/system-id.mjs";
import {linkSystemModule} from '../load-system-module.mjs';
import {linkWithSystemLocalization} from '../load-system-module.mjs';
import {systemI18n} from '../system-i18n.mjs';
import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import {readFile} from 'node:fs/promises';
const read=f=>readFile(new URL('../../modules/helpers/'+f,import.meta.url),'utf8');
async function load(){const messages=[];const context=vm.createContext({game:{i18n:await systemI18n('fr'),combat:{id:'c',round:1,started:true}},foundry:{utils:{escapeHTML:s=>s,getProperty:(o,p)=>p.split('.').reduce((v,k)=>v?.[k],o)}},ChatMessage:{getSpeaker:({actor})=>({actor:actor.uuid}),create:async d=>{messages.push(d);return d;}}});const passive=new vm.SourceTextModule(await read('reviewed-passives.js'),{context});await linkSystemModule(passive, ()=>{});await passive.evaluate();const roll=new vm.SourceTextModule(await read('roll-talents.js'),{context});await linkWithSystemLocalization(roll, context, ()=>{});await roll.evaluate();const dodge=new vm.SourceTextModule(await read('dodge-reaction.js'),{context});await linkSystemModule(dodge, ()=>roll);await dodge.evaluate();return {passive:passive.namespace,roll:roll.namespace,dodge:dodge.namespace,messages,context};}
const item=(name,rank)=>({name,type:'talent',system:{ranks:{ranked:true,current:rank}},flags:{}});
class Effect{constructor(data,{parent}){Object.assign(this,data);this.parent=parent;}}
function actor(name,rank){return {uuid:'Actor.a',name:'Test',isOwner:true,talentList:[{name,isRanked:true,rank}],system:{stats:{strain:{max:10,value:3}}},flags:{[SYSTEM_ID]:{}},getFlag(){return this.flags[SYSTEM_ID].rollTalentUsage;},async update(data){for(const [p,v]of Object.entries(data)){const ks=p.split('.');let o=this;for(const k of ks.slice(0,-1))o=o[k]??={};o[ks.at(-1)]=v;}}};}
test('passive ranks apply exactly once without effects, and ignore unlearned tree nodes',async()=>{const {passive:p}=await load();const spec={type:'specialization',system:{talents:{a:{name:'Filature',islearned:true,isRanked:true},b:{name:'Filature',islearned:false,isRanked:true},c:{name:'Filature',islearned:true,isRanked:true}}}};const a={items:[item('Endurci',3),item('Robustesse',2),item('Entraînement physique',2),spec]};const effects=p.reviewedPassiveEffects(a,Effect);const changes=effects.flatMap(e=>e.system.changes);assert.equal(changes.find(c=>c.key==='system.stats.wounds.max').value,3);assert.equal(changes.find(c=>c.key==='system.stats.strain.max').value,2);for(const skill of ['Athletics','Resilience','Coordination','Stealth'])assert.equal(changes.find(c=>c.key==='system.skills.'+skill+'.boost').value,2);assert.equal(JSON.stringify(p.reviewedPassiveEffects(a,Effect)),JSON.stringify(effects));});
test('old passive effects are replaced while unrelated modifiers survive',async()=>{const {passive:p}=await load();const parent=item('Endurci',2);const filtered=p.withoutReviewedChanges({parent,name:'old',system:{changes:[{key:'system.stats.wounds.max',value:4},{key:'system.stats.soak.value',value:1}]}});assert.equal(filtered.length,1);assert.equal(filtered[0].key,'system.stats.soak.value');assert.equal(p.withoutReviewedChanges({parent:item('Other',2),system:{changes:[{key:'system.stats.wounds.max',value:4}]}}),null);});
test('passive bonuses cannot be manually added a second time',async()=>{const {roll:r}=await load();for(const [name,skill,id]of [['Filature','Stealth','stalker'],['Entraînement physique','Athletics','physical-training']])assert.throws(()=>r.selectedRollTalents(actor(name,2),skill,[{id}]));});
test('Quick Strike checkbox supports all six combat skills and no social skill',async()=>{const {roll:r}=await load(),a=actor('Coup éclair',2);for(const skill of ['Brawl','Melee','Lightsaber','Ranged: Light','Ranged: Heavy','Gunnery'])assert.equal(r.selectedRollTalents(a,skill,[{id:'quick-strike'}])[0].boost,2);assert.equal(r.rollTalentOptions(a,'Charm').some(o=>o.id==='quick-strike'),false);});
test('prepaid Precise Aim never spends twice and cannot change its amount',async()=>{const {roll:r}=await load(),a=actor('Coup précis',2),s={id:'precise-aim',amount:2,targetDefence:3};await r.commitRollTalents(a,'Ranged: Light',[s]);assert.equal(a.system.stats.strain.value,5);await r.commitRollTalents(a,'Ranged: Light',[s],{precisePaid:s});assert.equal(a.system.stats.strain.value,5);assert.throws(()=>r.selectedRollTalents(a,'Melee',[{...s,amount:1}],{precisePaid:s}));await assert.rejects(()=>r.commitRollTalents(a,'Melee',[s]));});
test('standalone Dodge charges exact strain and announces the upgrade; invalid values never mutate',async()=>{const {dodge:d,messages}=await load(),a=actor('Esquive',2);for(const n of [0,3,1.5])await assert.rejects(()=>d.announceDodge(a,n));assert.equal(a.system.stats.strain.value,3);await d.announceDodge(a,2);assert.equal(a.system.stats.strain.value,5);assert.equal(messages.length,1);assert.match(messages[0].content,/2/);});
test('Dodge refunds when chat creation fails and refuses concurrent activation',async()=>{const {dodge:d,context}=await load(),a=actor('Dodge',2);context.ChatMessage.create=async()=>{throw Error('offline');};await assert.rejects(()=>d.announceDodge(a,1));assert.equal(a.system.stats.strain.value,3);a.isOwner=false;await assert.rejects(()=>d.announceDodge(a,1));});

test('preparing reviewed talents reads each specialization once and reflects a subsequent rank edit', async () => {
  const context = vm.createContext({game:{combat:null}});
  const mod = new vm.SourceTextModule(await read('reviewed-talent-state.js'), {context});
  await linkSystemModule(mod, ()=>{});
  await mod.evaluate();
  let reads = 0;
  const nodes = {a:{name:'Insight', islearned:true}, b:{name:'Well Rounded', islearned:false},
    c:{name:'Dedication', islearned:true, isRanked:true, rank:1}, empty:null};
  const item = {type:'specialization', system:{get talents(){reads++;return nodes;}}, flags:{
    [SYSTEM_ID]:{reviewedTalentChoices:{b:{skills:['Mechanics']}, c:{skills:['Brawn','Agility']}}},
  }};
  const a = {type:'character', items:[item], system:{skills:{Mechanics:{}, Perception:{}},
    characteristics:{Brawn:{value:2}, Agility:{value:1}}, stats:{}}};
  mod.namespace.applyReviewedActorData(a);
  assert.equal(reads, 1);
  assert.equal(a.system.skills.Perception.careerskill, true);
  assert.equal(a.system.skills.Mechanics.careerskill, undefined);
  assert.equal(a.system.characteristics.Agility.value, 1);
  nodes.b.islearned = true;
  nodes.c.rank = 2;
  mod.namespace.applyReviewedActorData(a);
  assert.equal(reads, 2);
  assert.equal(a.system.skills.Mechanics.careerskill, true);
  assert.equal(a.system.characteristics.Agility.value, 2);
});

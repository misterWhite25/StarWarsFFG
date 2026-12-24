import {linkSystemModule} from '../load-system-module.mjs';
import {systemI18n} from '../system-i18n.mjs';
const frI18n=await systemI18n('fr');
import {fileURLToPath} from 'node:url';
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';
const root=fileURLToPath(new URL('../../',import.meta.url)),registry=JSON.parse(fs.readFileSync(root+'assets/data/specialization-presentation.json'));
async function load(lang='fr'){const context=vm.createContext({game:{i18n:await systemI18n(lang)}});const m=new vm.SourceTextModule(fs.readFileSync(root+'modules/helpers/book-tree-presentation.js','utf8'),{context});await linkSystemModule(m, ()=>{});await m.evaluate();return m.namespace;}
const assassin={_id:'owned',name:'Assassin',type:'specialization',flags:{'swffg-compendium-bilingual':{key:'specialization.assas'}},img:'portrait.webp',system:{careerSkills:{a:'Melee',b:'Stealth',c:'Ranged: Heavy',d:'Skulduggery',empty:'(none)'}}};
test('Assassin: frozen canonical title, exact eight career and four bonus skills without empty entry',async()=>{const h=await load(),before=JSON.stringify(assassin),ctx=h.bookTreeContext({...assassin,name:'renamed locally'},registry);assert.equal(ctx.career,'Chasseur de primes');assert.equal(ctx.name,'Assassin');assert.equal(ctx.careerSkills.split(', ').length,8);assert.equal(ctx.bonusSkills.split(', ').length,4);assert.equal(ctx.bonusSkills.includes('(none)'),false);assert.equal(JSON.stringify(assassin),before);});
test('English labels and skill localization use the actual configuration',async()=>{const h=await load(),fr=h.bookTreeContext(assassin,registry,{skills:{Melee:{label:'skillMelee'}},localize:k=>k==='skillMelee'?'Corps à corps':k}),en=(await load('en')).bookTreeContext(assassin,registry,{lang:'en'});assert.ok(fr.bonusSkills.includes('Corps à corps'));assert.equal(en.career,'Bounty Hunter');assert.equal(en.careerSkillsLabel,'Career Skills');assert.equal(en.bonusSkillsLabel,'Bonus Career Skills');assert.equal(en.presentationLabel,'Overview');});
test('Activation is derived from the stored rule, unknown is not silently called active',async()=>{const h=await load();for(const activation of ['Passive','Passif',{value:'Passive'}])assert.equal(h.bookActivation({activation}).kind,'passive');for(const activation of ['Active (Incidental, Out of Turn)','Active (Maneuver)','Actif (Action)'])assert.equal(h.bookActivation({activation}).kind,'active');assert.equal(h.bookActivation({}).kind,'unknown');assert.equal((await load('en')).bookActivation({activation:'Passive'},'en').label,'Passive');});
test('Imported actor copy resolves by source ID; unrelated and universal trees do not inherit actor career',async()=>{const h=await load();assert.equal(h.resolveBookTree({...assassin,name:'custom',flags:{},_stats:{compendiumSource:'Compendium.swffg-compendium-bilingual.en-talents.Item.4cd56bfd9b539bf2'}},registry).key,'specialization.assas');const unknown=h.bookTreeContext({name:'Custom',system:{careerSkills:{}},flags:{}},registry);assert.equal(unknown.name,'Custom');assert.equal(unknown.career,'Spécialisation');assert.equal(unknown.hasIllustration,false);});
test('The sheet keeps the shared talent tree and a separate illustrated overview', () => {
  const sheet = fs.readFileSync(root + 'templates/items/ffg-specialization-sheet.html', 'utf8');
  const tree = fs.readFileSync(root + 'templates/parts/shared/ffg-specialization-tree.html', 'utf8');
  assert.match(sheet, /ffg-specialization-tree.html/);
  assert.doesNotMatch(sheet, /specialization-grid/);
  assert.match(tree, /^<div class="talent-grid specialization-grid /);
  assert.match(sheet, /ffg-book-title/);
  assert.match(sheet, /data-tab="overview"/);
  assert.match(sheet, /bookTree.illustration/);
  assert.match(tree, /ffg-book-cost[\s\S]*calculateSpecializationTalentCost key/);
  assert.match(tree, /data-link-top="{{talent.links-top-1}}"/);
  assert.match(tree, /data-buy-talent/);
  assert.match(tree, /data-manual-talent/);
  const header = sheet.slice(sheet.indexOf('<header'), sheet.indexOf('</header>'));
  assert.doesNotMatch(header, /enrichedDescription|popout-editor|<input/);
});
test('All 115 specializations have unique canonical IDs, Assassin references correct career and no document mutation is needed',()=>{assert.equal(registry.specializations.length,115);assert.equal(new Set(registry.specializations.map(r=>r.key)).size,115);const row=registry.specializations.find(r=>r.key==='specialization.assas');assert.equal(row.careers[0].key,'career.bounty-hunter');assert.deepEqual(row.bonusSkills.filter(x=>x!=='(none)'),['Melee','Stealth','Ranged: Heavy','Skulduggery']);});

import {systemI18n} from '../system-i18n.mjs';
import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';
import {loadSystemModule} from '../load-system-module.mjs';
async function api() {
  const context = vm.createContext({game: {i18n: await systemI18n('fr')}});
  return (await loadSystemModule('helpers/talent-tree-presentation.js', context)).namespace;
}
test('tree titles are uppercase while talent mentions use capitals including accents and apostrophes',async()=>{const a=await api();assert.equal(a.talentTitle('Bout portant'),'BOUT PORTANT');assert.equal(a.talentTitle('Entraînement physique'),'ENTRAÎNEMENT PHYSIQUE');assert.equal(a.talentNameInText('bout portant'),'Bout Portant');assert.equal(a.talentNameInText("tireur d’élite"),'Tireur D’Élite');});
test('mention formatting preserves dice icons and link targets, does not touch larger words, and handles overlapping names',async()=>{const a=await api();const html='<p>par rang de Bout portant et Maître des armures (amélioré).</p><a title="Bout portant" href="Bout portant">Bout portant</a><span class="dietype">b</span><p>Endurcissement</p>';const result=a.formatTalentMentions(html,['Bout portant','Maître des armures','Maître des armures (amélioré)','Endurci']);assert.match(result,/rang de Bout Portant/);assert.match(result,/Maître Des Armures \(Amélioré\)/);assert.match(result,/title="Bout portant" href="Bout portant">Bout Portant<\/a>/);assert.match(result,/<span class="dietype">b<\/span>/);assert.match(result,/Endurcissement/);assert.equal(a.formatTalentMentions(result,['Bout portant','Maître des armures','Maître des armures (amélioré)','Endurci']),result);});
test('known Point Blank summary is rephrased without modifying stored talent or custom rules',async()=>{const a=await api();const talent={name:'Bout portant',description:'Ajoutez 1 point de dégâts\npar rang de Bout portant à\nceux d’un coup d’une attaque\nréussie de Distance\n(armes lourdes) ou Distance\n(armes légères) effectuée à\nportée courte ou au contact.'};const before=JSON.stringify(talent);assert.equal(a.treeTalentDescription(talent,'old',['Bout portant']),'<p>'+a.pointBlankText+'</p>');assert.equal(JSON.stringify(talent),before);const custom={name:'Bout portant',description:'Règle maison : bonus spécifique.'};assert.equal(a.treeTalentDescription(custom,'<p>Règle maison de Bout portant : +2.</p>',['Bout portant']),'<p>Règle maison de Bout Portant : +2.</p>');});
test('tree header keeps subtitle and page once, merges bilingual references without repeating the specialization',async()=>{const a=await api();const html='<h4>Commando - Frapper comme l’éclair</h4><p>Voir p.89 du Livre de règles de L’Ere de la Rébellion.</p><h3>Sources:</h3><h4>Age of Rebellion Core Rulebook</h4>';const result=a.treeHeaderDescription(html,'Commando');assert.doesNotMatch(result,/Commando|Age of Rebellion|Sources:/);assert.match(result,/Frapper comme l’éclair/);assert.match(result,/p\. 89/);assert.equal((result.match(/Rébellion/g)??[]).length,1);});
test('header preserves unknown distinct books, links and custom notes rather than assuming duplicates',async()=>{const a=await api();const html='<h4>Arbre personnalisé</h4><p><a href="https://example.test">Note</a></p><h3>Sources:</h3><h4>Supplément A</h4><h4>Supplément B</h4><p>Annotation MJ.</p>';const result=a.treeHeaderDescription(html,'Arbre personnalisé');assert.match(result,/Supplément A/);assert.match(result,/Supplément B/);assert.match(result,/Annotation MJ/);assert.match(result,/href="https:\/\/example.test"/);assert.doesNotMatch(result,/Arbre personnalisé/);});
test('unstructured or empty descriptions remain usable without fabricated sources',async()=>{const a=await api();assert.equal(a.treeHeaderDescription('','X'),'');assert.equal(a.treeHeaderDescription('<p>Description libre.</p>','X'),'<p>Description libre.</p>');assert.equal(a.formatTalentMentions('<script>Bout portant</script><p>Bout portant</p>',['Bout portant']),'<script>Bout portant</script><p>Bout Portant</p>');});

test('sheet and creation-guide preparation format the same related talents and retain the original text', async () => {
  const context = vm.createContext({game: {i18n: await systemI18n('fr')},
    foundry: {applications: {ux: {TextEditor: {enrichHTML: async text => '<p>' + text + '</p>'}}}}});
  const sheet = await loadSystemModule('helpers/talent-tree-presentation.js', context);
  const wizard = await loadSystemModule('helpers/wizard-book-trees.mjs', context);
  const talents = {
    talent0: {name: 'bout portant', description: 'Utilisez bout portant.', activation: 'Passive'},
    talent1: {name: 'armurier', description: 'Puis bout portant ou armurier.', activation: 'Action'},
  };
  const draft = structuredClone(talents), slots = Object.values(structuredClone(talents));
  await sheet.namespace.prepareBookTalents({}, slots, talents);
  await wizard.namespace.prepareBookTalents({}, draft);
  assert.deepEqual(slots, Object.values(draft));
  assert.equal(slots[1].enrichedDescription, '<p>Puis Bout Portant ou Armurier.</p>');
  assert.equal(slots[1].description, talents.talent1.description);
});

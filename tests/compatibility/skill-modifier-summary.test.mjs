import test from 'node:test';import assert from 'node:assert/strict';
import {collectSkillModifiers} from '../../modules/helpers/skill-modifier-summary.js';
const actor=entries=>({uuid:'Actor.a',system:{skills:{Medicine:{rank:2,boost:1,setback:2,remsetback:1},Stealth:{boost:0},Athletics:{boost:NaN}}},getFlag:()=>entries});
test('prepared skill modifiers exclude ranks, zeroes and invalid values without mutation',()=>{const a=actor([]),before=structuredClone(a.system);const result=collectSkillModifiers(a);assert.equal(result.skills.length,1);assert.deepEqual(result.skills[0].values.map(v=>[v.field,v.value]),[['boost',1],['setback',2],['remsetback',1]]);assert.deepEqual(a.system,before);});
test('pending modifiers exclude used entries and other scenes',()=>{const a=actor([{id:'yes',subjectUuid:'Scene.s.Token.a',state:'pending',boost:2},{id:'used',subjectUuid:'Scene.s.Token.a',state:'used',boost:1},{id:'other',subjectUuid:'Scene.other.Token.a',state:'pending',boost:1}]);const tokens=[{uuid:'Scene.s.Token.a',name:'A',actor:a}];assert.deepEqual(collectSkillModifiers(a,{tokens}).pending.map(e=>e.id),['yes']);});
test('linked identical tokens retain separate effects instead of summing them',()=>{const a=actor([{id:'a',subjectUuid:'Token.a',state:'pending',boost:1},{id:'b',subjectUuid:'Token.b',state:'pending',boost:2}]);const tokens=['a','b'].map(id=>({uuid:'Token.'+id,name:'Même PNJ',actor:a}));const result=collectSkillModifiers(a,{tokens});assert.equal(result.multipleTokens,true);assert.deepEqual(result.pending.map(e=>[e.tokenLabel,e.boost]),[['Même PNJ · 1',1],['Même PNJ · 2',2]]);});
test('explicit token sheet only displays that token effects',()=>{const a=actor([{id:'a',subjectUuid:'Token.a',state:'pending',boost:1},{id:'b',subjectUuid:'Token.b',state:'pending',boost:2}]);const tokens=['a','b'].map(id=>({uuid:'Token.'+id,name:'PNJ',actor:a}));assert.deepEqual(collectSkillModifiers(a,{tokens,subjectUuid:'Token.b'}).pending.map(e=>e.id),['b']);});
test('other actors are excluded and reasons and skill restrictions are preserved',()=>{const a=actor([{id:'a',subjectUuid:'Token.a',state:'pending',boost:1,skill:'Medicine',reason:'Aide'}]);const tokens=[{uuid:'Token.a',name:'A',actor:a},{uuid:'Token.b',name:'B',actor:{uuid:'Actor.b',getFlag:()=>[{id:'wrong',subjectUuid:'Token.b',state:'pending',boost:9}]}}];const result=collectSkillModifiers(a,{tokens});assert.equal(result.pending.length,1);assert.equal(result.pending[0].reason,'Aide');assert.equal(result.pending[0].skill,'Medicine');});
test('consumed or removed effects disappear on the next collection',()=>{let entries=[{id:'a',subjectUuid:'Token.a',state:'pending',setback:2}];const a=actor(entries),tokens=[{uuid:'Token.a',name:'A',actor:a}];assert.equal(collectSkillModifiers(a,{tokens}).pending.length,1);entries[0].state='used';assert.equal(collectSkillModifiers(a,{tokens}).pending.length,0);});

test('a scene with linked and synthetic tokens resolves only matching actors and reads shared flags once', () => {
  let reads = 0;
  const a = {id:'a', uuid:'Actor.a', getFlag(){reads++;return [
    {id:'first', subjectUuid:'Token.a', state:'pending', boost:1},
    {id:'second', subjectUuid:'Token.a', state:'pending', boost:2},
  ];}};
  const tokens = [
    {uuid:'Token.a', name:'Guard', actorId:'a', actor:a},
    {uuid:'Token.b', name:'Guard', actorId:'a', actor:a},
    {uuid:'Token.other', actorId:'b', get actor(){assert.fail('Unrelated actor was resolved');}},
    {uuid:'Token.clone', name:'Guard', actorId:'a', actor:{uuid:'Scene.s.Token.clone.Actor.a'}},
  ];
  const pending = collectSkillModifiers(a, {tokens}).pending;
  assert.equal(reads, 1);
  assert.deepEqual(pending.map(entry => [entry.id, entry.tokenLabel]), [['first','Guard · 1'],['second','Guard · 1']]);
});

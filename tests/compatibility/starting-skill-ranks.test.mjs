import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const context = vm.createContext();
async function moduleFrom(file) {
  const source = await readFile(new URL('../../modules/helpers/' + file, import.meta.url), 'utf8');
  return new vm.SourceTextModule(source, {context});
}
const ranks = await moduleFrom('starting-skill-ranks.js');
await ranks.link(async specifier => specifier.endsWith('advancement.js') ? moduleFrom('advancement.js')
  : new vm.SyntheticModule(['xpLogEarn', 'xpLogSpend'], function () {
    this.setExport('xpLogEarn', () => {});
    this.setExport('xpLogSpend', () => {});
  }, {context}));
await ranks.evaluate();
const {startingRankUpdates} = ranks.namespace;

function character({priorGrant = false, existing = 0, completed = false} = {}) {
  const careerSkills = {first:'A', second:'B', third:'C', fourth:'D', fifth:'E', sixth:'F'};
  const items = [
    {type:'career', system:{careerSkills, attributes: priorGrant ? {
      attrExisting:{modtype:'Skill Rank', mod:'A', value:1},
    } : {}}},
    {type:'specialization', system:{careerSkills:{first:'A', second:'B', third:'G'}}},
  ];
  const skills = Object.fromEntries([...new Set([...Object.values(careerSkills), 'G'])]
    .map(name => [name, {rank:name === 'A' ? existing : 0}]));
  return {
    items, type:'character', isOwner:true,
    system:{skills},
    _source:{system:{skills:structuredClone(skills)}},
    getFlag:() => completed ? {} : null,
  };
}

test('career and specialization may each contribute one rank, and saving records both selections', () => {
  const changes = startingRankUpdates(character(), 'fad', {career:['A','B','C'], specialization:['A','B']});
  assert.equal(changes['system.skills.A.rank'], 2);
  assert.equal(changes['system.skills.B.rank'], 2);
  assert.equal(changes['system.skills.C.rank'], 1);
  assert.deepEqual(Array.from(changes['flags.starwarsffg.startingSkillRanks'].career), ['A','B','C']);
  assert.deepEqual(Array.from(changes['flags.starwarsffg.startingSkillRanks'].specialization), ['A','B']);
});

test('starting ranks respect the creation cap and a previous award is counted once', () => {
  const choices = {career:['A','B','C'], specialization:['A','G']};
  assert.equal(startingRankUpdates(character({existing:1}), 'fad', choices), null);
  const old = character({priorGrant:true, existing:1});
  old._source.system.skills.A.rank = 0;
  const changes = startingRankUpdates(old, 'fad', {career:['B','C'], specialization:['A','G']});
  assert.equal(changes['system.skills.A.rank'], 1);
  assert.deepEqual(Array.from(changes['flags.starwarsffg.startingSkillRanks'].career), ['A','B','C']);
  assert.equal(startingRankUpdates(character({completed:true}), 'fad', choices), null);
});

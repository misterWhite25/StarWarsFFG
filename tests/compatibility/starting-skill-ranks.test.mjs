import { SYSTEM_ID } from "../../modules/system-id.mjs";
import assert from 'node:assert/strict';
import {loadSystemModule} from '../load-system-module.mjs';
import test from 'node:test';
import vm from 'node:vm';

const api = await loadSystemModule('helpers/starting-skill-ranks.js', vm.createContext(), {
  'helpers/actor-helpers.js': {xpLogEarn() {}, xpLogSpend() {}},
});
const {startingRankUpdates} = api.namespace;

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

test('an empty skill list cannot consume the one-time starting choices', () => {
  const actor = character();
  actor.items[0].system.careerSkills = {};
  actor.items[1].system.careerSkills = {first: '(none)', second: 'Unrecognized'};
  assert.equal(startingRankUpdates(actor, 'eote', {career: [], specialization: []}), null);
});

test('career and specialization may each contribute one rank, and saving records both selections', () => {
  const changes = startingRankUpdates(character(), 'fad', {career:['A','B','C'], specialization:['A','B']});
  assert.equal(changes['system.skills.A.rank'], 2);
  assert.equal(changes['system.skills.B.rank'], 2);
  assert.equal(changes['system.skills.C.rank'], 1);
  assert.deepEqual(Array.from(changes[`flags.${SYSTEM_ID}.startingSkillRanks`].career), ['A','B','C']);
  assert.deepEqual(Array.from(changes[`flags.${SYSTEM_ID}.startingSkillRanks`].specialization), ['A','B']);
});

test('starting ranks respect the creation cap and a previous award is counted once', () => {
  const choices = {career:['A','B','C'], specialization:['A','G']};
  assert.equal(startingRankUpdates(character({existing:1}), 'fad', choices), null);
  const old = character({priorGrant:true, existing:1});
  old._source.system.skills.A.rank = 0;
  const changes = startingRankUpdates(old, 'fad', {career:['B','C'], specialization:['A','G']});
  assert.equal(changes['system.skills.A.rank'], 1);
  assert.deepEqual(Array.from(changes[`flags.${SYSTEM_ID}.startingSkillRanks`].career), ['A','B','C']);
  assert.equal(startingRankUpdates(character({completed:true}), 'fad', choices), null);
});

test('legacy career and specialization attributes work with empty slots, duplicates and false flags', () => {
  const actor = character();
  const [career, spec] = actor.items;
  const legacy = (mod, value) => ({modtype:'Career Skill', mod, value});
  career.system.attributes = [...'ABCDEFA'].map(skill => legacy(skill, null));
  spec.system.attributes = [...'ABG'].map(skill => legacy(skill, false));
  career.system.careerSkills = spec.system.careerSkills = {first:'(none)'};
  const [first, second] = api.namespace.startingSkillChoices(actor, 'eote');
  assert.deepEqual([...first.skills], [...'ABCDEF']);
  assert.deepEqual([...second.skills], [...'ABG']);
  assert.equal(first.limit, 3);
  assert.equal(startingRankUpdates(actor, 'eote', {career:['A','B','C'], specialization:['A','G']})['system.skills.A.rank'], 2);
  spec.system.careerSkills = {first:'C'};
  assert.deepEqual([...api.namespace.startingSkillChoices(actor, 'eote')[1].skills], ['C']);
});

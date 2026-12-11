import test from 'node:test';
import assert from 'node:assert/strict';
import {isDeepStrictEqual} from 'node:util';
import vm from 'node:vm';
import {loadSystemModule} from '../load-system-module.mjs';

const adversaries = 'swffg-compendium-bilingual-steelers-adversaries.en-actors';
const equipment = 'swffg-compendium-bilingual-steelers-equipment.en-items';

async function fixture(initial = {}) {
  const weapons = [{type: 'weapon', name: 'Blaster', img: 'art/blaster.webp'}];
  const actors = ['agent', 'pilot'].map(id => ({
    id, pack: adversaries, items: [{id: 'pistol', type: 'weapon', name: 'Blaster'}],
  }));
  const packs = new Map([
    [adversaries, {visible: true, getDocuments: async () => actors}],
    [equipment, {visible: true, getIndex: async () => weapons}],
  ]);
  let value = initial;
  let onChange;
  const writes = [], renders = [], instances = new Map();
  const settings = {
    register: (_scope, _key, options) => { onChange = options.onChange; },
    get: () => value,
    set: async (_scope, _key, next) => { writes.push(next); value = next; onChange(next); },
  };
  const ctx = vm.createContext({
    game: {user: {isGM: true}, packs, settings},
    foundry: {utils: {equals: isDeepStrictEqual}, applications: {instances}},
  });
  const {namespace} = await loadSystemModule('helpers/adversary-equipment-art.mjs', ctx);
  namespace.registerAdversaryEquipmentArtwork();
  const show = (name, document, rendered = true) => instances.set(name, {document, rendered, render: () => renders.push(name)});
  return {sync: namespace.syncAdversaryEquipmentArtwork, actors, weapons, writes, renders, show};
}

test('repeating a sync skips the setting write; removals refresh only the affected actor and item sheets', async () => {
  const {sync, actors, writes, renders, show} = await fixture();
  for (const actor of actors) {
    show(actor.id, actor);
    show(actor.id + '/pistol', {id: 'pistol', parent: actor, pack: adversaries});
    show(actor.id + '/coat', {id: 'coat', parent: actor, pack: adversaries});
  }
  show('closed', actors[0], false);
  show('world', {id: 'agent', pack: null});

  assert.equal((await sync()).updated, 2);
  assert.equal(writes.length, 1);
  assert.equal(renders.length, 6);
  renders.length = 0;
  actors.reverse();
  assert.equal((await sync()).updated, 0);
  assert.equal(writes.length, 1);
  assert.equal(renders.length, 0);

  actors.find(actor => actor.id === 'agent').items[0].img = 'art/custom.webp';
  assert.equal((await sync()).updated, 0);
  assert.equal(writes.length, 2);
  assert.deepEqual(Object.keys(writes.at(-1).actors), ['pilot']);
  assert.deepEqual(renders, ['agent', 'agent/pistol']);
});

test('first empty snapshot disables fallback matching; identical empty results skip further writes', async () => {
  const {sync, actors, writes} = await fixture();
  actors.length = 0;
  await sync();
  await sync();
  assert.equal(writes.length, 1);
  assert.deepEqual(Object.keys(writes[0].actors), []);
});

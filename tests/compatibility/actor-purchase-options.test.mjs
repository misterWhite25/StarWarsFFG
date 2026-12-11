import assert from 'node:assert/strict';
import test from 'node:test';
import {specializationPurchaseOptions, talentPurchaseOptions} from '../../modules/helpers/actor-purchase-options.mjs';
import {forcePowerPurchaseOptions} from '../../modules/helpers/force-power-purchases.mjs';

const core = 'swffg-compendium-bilingual-steelers-core_rule.en-talents';
function installCatalogue(t, setting, rows, world) {
  const requested = [];
  const pack = {
    visible: true, documentName: 'Item', metadata: {label: 'Catalogue'},
    getIndex: async ({fields}) => { requested.push(fields); return rows; },
    getDocuments: () => assert.fail('Opening the selector must only read the index'),
  };
  const hidden = {...pack, visible: false, getIndex: () => assert.fail('Hidden pack was read')};
  const previous = globalThis.game;
  globalThis.game = {
    packs: new Map([[core, pack], ['private', hidden]]), settings: {get: () => setting},
    items: world, i18n: {lang: 'fr', localize: () => 'Monde'},
  };
  t.after(() => { if (previous === undefined) delete globalThis.game; else globalThis.game = previous; });
  return requested;
}

test('talent selector builds the same purchase prices and links from world items and pack indexes', async t => {
  const rows = [
    {_id: 'p1', uuid: 'Compendium.' + core + '.Item.p1', name: 'Endurci', type: 'talent', system: {tier: 2}},
    {_id: 'p2', uuid: 'Compendium.' + core + '.Item.p2', name: 'Acquis', type: 'talent'},
    {_id: 'other', name: 'Objet', type: 'gear'},
  ];
  const world = [{id: 'w1', uuid: 'Item.w1', name: 'Nouveau', type: 'talent'}];
  const fields = installCatalogue(t, 'private, ' + core + ',' + core, rows, world);
  const groups = await talentPurchaseOptions([{name: 'Endurci', isRanked: true, rank: 2}, {name: 'Acquis', isRanked: false}]);
  assert.deepEqual(groups, [
    {pack: 'Monde', items: [{name: 'Nouveau', id: 'w1', source: 'Item.w1', cost: 5}]},
    {pack: 'Catalogue', items: [{name: 'Endurci', id: 'p1', source: rows[0].uuid, cost: 20}]},
  ]);
  assert.deepEqual(fields, [['type', 'system.tier']]);
});

test('Force power selector includes core, filters other types and preserves costs and rating groups', async t => {
  const power = {_id: 'p1', uuid: 'Compendium.' + core + '.Item.p1', name: 'Influence', type: 'forcepower',
    system: {base_cost: 10, required_force_rating: '2'}};
  const world = [{id: 'w1', uuid: 'Item.w1', name: 'Déplacement', type: 'forcepower', system: {}}];
  const fields = installCatalogue(t, 'private', [power, {type: 'specialization'}], world);
  assert.deepEqual(await forcePowerPurchaseOptions(), {
    selectableItems: [
      {name: 'Déplacement', id: 'w1', source: 'Item.w1', cost: 0, requiredForceRating: 0},
      {name: 'Influence', id: 'p1', source: power.uuid, cost: 10, requiredForceRating: 2},
    ],
    groups: [0, 2],
  });
  assert.deepEqual(fields, [['type', 'system.base_cost', 'system.required_force_rating']]);
});

test('specializations keep linked career options separate and respect the out-of-career XP threshold', async t => {
  const rows = ['Liée', 'Universelle', 'Extérieure'].map((name, n) => ({
    _id: 's' + n, type: 'specialization', name, uuid: 'Compendium.' + core + '.Item.s' + n,
    system: {universal: n === 1},
  }));
  const fields = installCatalogue(t, core, [...rows, {type: 'talent'}], []);
  const inCareer = {firstSlot: {name: 'Liée', source: rows[0].uuid}};
  const option = item => ({name: item.name, id: item._id, source: item.uuid});
  assert.deepEqual(await specializationPurchaseOptions(inCareer, false), {universal: [option(rows[1])], outCareer: []});
  assert.deepEqual(await specializationPurchaseOptions(inCareer, true), {
    universal: [option(rows[1])], outCareer: [option(rows[2])],
  });
  assert.deepEqual(fields, Array(2).fill(['type', 'system.universal']));
});

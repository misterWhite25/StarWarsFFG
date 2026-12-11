import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import {loadSystemModule} from '../load-system-module.mjs';

const packId = 'world.oggdudegear';

async function fixture() {
  const pack = {
    documentName: 'Item', index: new Map([['old', {}]]), locked: true,
    async configure({locked}) { this.locked = locked; },
  };
  const packs = new Map([[packId, pack]]);
  let fail = false, batchCount = 0;
  const context = vm.createContext({
    game: {packs}, CONFIG: {temporary: {}},
    foundry: {
      applications: {api: {ApplicationV2: class {}, HandlebarsApplicationMixin: base => base}},
      utils: {randomID: () => 'revision'},
      documents: {async modifyBatch(operations) {
        const prepared = [...operations];
        batchCount++;
        return prepared.map(op => {
          assert.equal(op.action, 'delete');
          for (const id of op.ids) packs.get(op.pack).index.delete(id);
          if (fail) throw Error('Connection interrupted after a write');
          return op.ids;
        });
      }},
    },
  });
  const {namespace} = await loadSystemModule('importer/oggdude/replacement.js', context);
  return {...namespace, context, pack, failAfterWrite: () => { fail = true; }, batchCount: () => batchCount};
}

function xml(root, records = []) {
  return {
    documentElement: {localName: root, children: records.map(([localName, key]) => ({
      localName, querySelector: () => key == null ? null : {textContent: key},
    }))},
  };
}

test('replacement rejects syntactically valid files without the expected OggDude records', async () => {
  const {validateReplacementXml, context, pack, batchCount} = await fixture();
  for (const document of [xml('Other'), xml('Gears'), xml('Gears', [['Gear', ' ']])]) {
    assert.throws(() => validateReplacementXml(document, 'Gear.xml'), /Invalid OggDude records/);
  }
  assert.equal(validateReplacementXml(xml('Gears', [['Gear', 'NEW']]), 'Gear.xml'), 1);

  const {default: DataImporter} = (await loadSystemModule('importer/data-importer.js', context, {
    'importer/import-helpers.js': {default: {stringToXml: data => data}},
    'importer/oggdude/oggdude.js': {default: {Meta: [{itemName: 'gear', fileNames: ['Gear.xml']}]}},
  })).namespace;
  const importer = new DataImporter();
  importer.element = {querySelector: () => ({checked: true})};
  importer.shouldImport = {gear: true};
  importer._writeSelected = async () => assert.fail('invalid records must never reach the write phase');
  importer.close = async () => assert.fail('invalid records must never report success');
  const malformedGear = {name: 'Gear.xml', async: async () => ({...xml('Other'), querySelector: () => null})};
  await assert.rejects(importer._importSelected({files: {malformedGear}}), /Invalid OggDude records/);

  assert.deepEqual([...pack.index.keys()], ['old']);
  assert.equal(batchCount(), 0);
});

test('an incomplete import discards only its new records and restores the original lock', async () => {
  const {OggDudeReplacement, pack} = await fixture();
  const replacement = new OggDudeReplacement(new Map([['gear', 2]]));
  pack.locked = false;
  pack.index.set('new', {});
  replacement.record(packId, 'new');
  await assert.rejects(replacement.commit(), /Incomplete import/);
  await replacement.discard();
  await replacement.restoreLocks();
  assert.deepEqual([...pack.index.keys()], ['old']);
  assert.equal(pack.locked, true);
});

test('a complete import retires the old documents and keeps the original compendium', async () => {
  const {OggDudeReplacement, pack, batchCount} = await fixture();
  const replacement = new OggDudeReplacement(new Map([['gear', 1]]));
  pack.index.set('new', {});
  replacement.record(packId, 'new');
  await replacement.commit();
  assert.deepEqual([...pack.index.keys()], ['new']);
  assert.equal(batchCount(), 1);
});

test('an interrupted retirement preserves the new documents even when the acknowledgement is lost', async () => {
  const {OggDudeReplacement, pack, failAfterWrite} = await fixture();
  const replacement = new OggDudeReplacement(new Map([['gear', 1]]));
  pack.index.set('new', {});
  replacement.record(packId, 'new');
  failAfterWrite();
  await assert.rejects(replacement.commit(), /Connection interrupted/);
  await replacement.discard();
  assert.deepEqual([...pack.index.keys()], ['new']);
});

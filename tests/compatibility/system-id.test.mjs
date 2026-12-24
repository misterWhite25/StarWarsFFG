import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {join} from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import {SYSTEM_ID} from '../../modules/system-id.mjs';

const root = new URL('../../', import.meta.url);
const source = readFileSync(new URL('modules/system-id.mjs', root), 'utf8');

async function loadIdentity(game) {
  const identity = new vm.SourceTextModule(source, {
    context: vm.createContext({game}),
    initializeImportMeta(meta) {
      meta.url = 'https://example.test/vtt/systems/test-folder/modules/system-id.mjs?v=2';
    },
  });
  await identity.link(() => assert.fail('Package identity must load independently'));
  await identity.evaluate();
  return identity.namespace;
}

test('Foundry identity takes precedence over the installed folder', async () => {
  const id = await loadIdentity({system: {id: 'active-system'}});
  assert.equal(id.SYSTEM_ID, 'active-system');
  assert.equal(id.SYSTEM_PATH, 'systems/active-system');
  assert.equal(id.SYSTEM_SOCKET, 'system.active-system');
});

test('early imports resolve the system folder before Foundry creates game', async () => {
  const id = await loadIdentity();
  assert.equal(id.SYSTEM_ID, 'test-folder');
  assert.equal(id.SYSTEM_PATH, 'systems/test-folder');
  assert.equal(id.SYSTEM_SOCKET, 'system.test-folder');
});

test('standalone tools match the manifest and runtime files avoid hardcoded IDs', () => {
  const manifest = JSON.parse(readFileSync(new URL('system.json', root), 'utf8'));
  assert.equal(SYSTEM_ID, manifest.id);
  for (const dir of ['modules', 'templates', 'styles', 'scss', 'lang']) {
    for (const entry of readdirSync(new URL(dir, root), {recursive: true, withFileTypes: true})) {
      if (!entry.isFile() || !/\.(m?js|html|hbs|s?css|json)$/.test(entry.name)) continue;
      const path = join(entry.parentPath, entry.name);
      if (path.endsWith(join('modules', 'system-id.mjs'))) continue;
      assert.ok(!readFileSync(path, 'utf8').includes(manifest.id), path);
    }
  }
});

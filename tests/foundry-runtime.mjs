import {existsSync} from 'node:fs';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

// Foundry is optional for the unit suite. FOUNDRY_ROOT also supports custom installations and CI.
const root = process.env.FOUNDRY_ROOT || [
  join(homedir(), 'foundry', 'commun', 'app'),
  join(homedir(), 'foundry-v14'),
].find(directory => existsSync(join(directory, 'common', 'utils', 'helpers.mjs')));

export function foundryFile(relative) {
  return root ? pathToFileURL(join(root, relative)) : null;
}

import {readFile} from 'node:fs/promises';
import path from 'node:path';

import {runVisibly} from '../exec/index.js';

/**
 * Runs a manifest script of the package in `dir`, if it has one. Unlike `npm run`, this leaves out
 * its `pre` and `post` scripts, which `preversion`, `version` and `postversion` are to each other.
 */
export async function runScript(root: string, dir: string, name: string): Promise<void> {
  const cwd = path.join(root, dir);
  const manifestFile = path.join(cwd, 'package.json');
  const manifest = JSON.parse(await readFile(manifestFile, 'utf8')) as {
    name?: string;
    version?: string;
    scripts?: Record<string, string>;
  };
  const script = manifest.scripts?.[name];
  if (!script) {
    return;
  }
  const binDirs = [cwd, root].map((base) => path.join(base, 'node_modules', '.bin'));
  const env = {
    ...process.env,
    PATH: [...new Set(binDirs), process.env.PATH].join(path.delimiter),
    npm_lifecycle_event: name,
    npm_package_json: manifestFile,
    npm_package_name: manifest.name,
    npm_package_version: manifest.version,
  };
  process.stderr.write(`> ${manifest.name ?? dir} ${name}: ${script}\n`);
  await runVisibly(script, [], {cwd, env, shell: true});
}

/** Brings `package-lock.json` in line with the manifests, without installing anything. */
export function updateLockfile(root: string): Promise<void> {
  // Through a shell, as Windows cannot start `npm.cmd` directly.
  return runVisibly('npm install --package-lock-only --ignore-scripts --no-audit --no-fund', [], {
    cwd: root,
    shell: true,
  });
}

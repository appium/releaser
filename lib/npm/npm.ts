import {readFile} from 'node:fs/promises';
import path from 'node:path';

import {waitForCondition} from 'asyncbox';

import {captureOutput, runVisibly} from '../exec/index.js';

// Goes into a shell command line, unlike package names, which the workspaces validate.
const DIST_TAG = /^[a-z][\w.-]*$/i;
// npm processes publishes asynchronously, so an accepted version can take minutes to show up.
const APPEARANCE = {waitMs: 10 * 60_000, intervalMs: 15_000};
// Not just "previously published", which npm also says when refusing to move `latest` back.
const ALREADY_THERE = /publish over the previously published|previously staged version/i;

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

/** The versions the registry serves; none for a package it does not know. */
export async function listPublishedVersions(root: string, name: string): Promise<string[]> {
  try {
    // Through a shell, as for the lockfile.
    const command = `npm view ${name} versions --json --prefer-online`;
    const stdout = await captureOutput(command, [], root, {shell: true});
    // A single version comes as a string.
    return stdout.trim() ? [JSON.parse(stdout) as string | string[]].flat() : [];
  } catch (err) {
    const {stdout, stderr} = err as {stdout?: string; stderr?: string};
    if (`${stdout}${stderr}`.includes('E404')) {
      return [];
    }
    throw err;
  }
}

/**
 * Publishes the package in `dir`. `exists` means npm has the version already, or is processing it;
 * `conflict` that Sigstore's transparency log refused the provenance, which a new attempt gets past.
 */
export async function publishPackage(
  root: string,
  dir: string,
  distTag?: string,
): Promise<'published' | 'exists' | 'conflict'> {
  if (distTag !== undefined && !DIST_TAG.test(distTag)) {
    throw new Error(`Invalid dist-tag: ${JSON.stringify(distTag)}`);
  }
  const command = distTag ? `npm publish --tag ${distTag}` : 'npm publish';
  try {
    await runVisibly(command, [], {cwd: path.join(root, dir), shell: true, capture: true});
    return 'published';
  } catch (err) {
    const output = (err as {output?: string}).output ?? '';
    if (ALREADY_THERE.test(output)) {
      return 'exists';
    }
    if (output.includes('TLOG_CREATE_ENTRY_ERROR')) {
      return 'conflict';
    }
    const reason = readErrors(output);
    throw new Error(`${(err as Error).message}${reason && `: ${reason}`}`, {cause: err});
  }
}

/** Resolves once the registry serves the version. */
export async function waitForPublishedVersion(
  root: string,
  name: string,
  version: string,
  timing = APPEARANCE,
): Promise<void> {
  let failure = '';
  const isServed = async () => {
    try {
      const served = (await listPublishedVersions(root, name)).includes(version);
      failure = '';
      return served;
    } catch (err) {
      // A hiccup of the registry; the next poll may get through.
      failure = `: ${(err as Error).message}`;
      return false;
    }
  };
  try {
    await waitForCondition(isServed, timing);
  } catch (err) {
    throw new Error(`${name}@${version} did not appear on the registry${failure}`, {cause: err});
  }
}

/** What npm reported as the error, on one line. */
function readErrors(output: string): string {
  const prefix = 'npm error ';
  return output
    .split('\n')
    .filter((line) => line.startsWith(prefix) && !line.includes('A complete log'))
    .map((line) => line.slice(prefix.length).trim())
    .join(' ');
}

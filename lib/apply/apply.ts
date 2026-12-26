import path from 'node:path';

import type {PlannedRelease} from '../planning/index.js';
import {sortByDependencies} from '../workspaces/index.js';
import {prependEntry} from './changelog.js';
import {updateManifest} from './manifest.js';
import type {ApplyInput, ReleaseScripts} from './types.js';

/**
 * Writes the versions, local ranges and changelogs of a release, running the `preversion` and
 * `version` scripts around them as lerna does. Returns the files written.
 */
export async function applyReleases({releases, files, scripts, renderEntry}: ApplyInput): Promise<string[]> {
  const versions = new Map(releases.map(({name, to}) => [name, to]));
  const written: string[] = [];
  await runRootScript(releases, scripts, 'preversion');
  // One at a time, dependencies first, as the scripts of a package may rely on them.
  for (const release of sortReleases(releases)) {
    const {name, dir, to, dependencies} = release;
    await scripts.runScript(dir, 'preversion');
    const manifestFile = path.posix.join(dir, 'package.json');
    // Read after `preversion`, which may have changed it.
    const manifest = await files.readFile(manifestFile);
    if (manifest === undefined) {
      throw new Error(`${manifestFile} is missing`);
    }
    const ranges = new Map(dependencies.map((dependency) => [dependency, versions.get(dependency) as string]));
    await files.writeFile(manifestFile, updateManifest(manifest, to, ranges));
    await scripts.runScript(dir, 'version');
    const changelogFile = path.posix.join(dir, 'CHANGELOG.md');
    const [changelog, entry] = await Promise.all([files.readFile(changelogFile), renderEntry(release)]);
    await files.writeFile(changelogFile, prependEntry(changelog, entry, name));
    written.push(manifestFile, changelogFile);
  }
  await runRootScript(releases, scripts, 'version');
  return written;
}

/** Runs the `postversion` scripts, in the order of the others; meant for after committing and tagging. */
export async function runPostversionScripts(releases: PlannedRelease[], scripts: ReleaseScripts): Promise<void> {
  for (const {dir} of sortReleases(releases)) {
    await scripts.runScript(dir, 'postversion');
  }
  await runRootScript(releases, scripts, 'postversion');
}

// As lerna does: a root that is itself released runs its scripts as a package only, next to others too.
async function runRootScript(releases: PlannedRelease[], scripts: ReleaseScripts, name: string): Promise<void> {
  if (!releases.some(({dir}) => dir === '.')) {
    await scripts.runScript('.', name);
  }
}

function sortReleases(releases: PlannedRelease[]): PlannedRelease[] {
  return sortByDependencies(releases, ({dependencies}) => dependencies);
}

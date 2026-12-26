import path from 'node:path';

import {applyReleases, sortByDependencies} from '../apply/index.js';
import {renderChangelogEntry} from '../conventions/index.js';
import {WorkingTree} from '../files/index.js';
import {GitRepository} from '../git/index.js';
import {runScript, updateLockfile} from '../npm/index.js';
import type {Plan, PlannedRelease} from '../planning/index.js';
import {RELEASE_SUBJECT} from '../versions/index.js';
import {planRelease, type PlanReleaseOptions} from './plan.js';

const REMOTE = 'origin';
const LOCKFILE = 'package-lock.json';

export interface VersionReleaseOptions extends Omit<PlanReleaseOptions, 'ref'> {
  /** Write the files, but leave committing, tagging and pushing out. */
  dryRun?: boolean;
}

export interface VersionResult extends Plan {
  /** `superseded`: the remote branch has moved, so the run for its new head releases instead. */
  outcome: 'released' | 'dry-run' | 'nothing' | 'superseded';
}

/**
 * Versions the packages that need a release: writes manifests, lockfile and changelogs, then commits,
 * tags and pushes. A failure leaves the branch as it was.
 */
export async function versionRelease(options: VersionReleaseOptions): Promise<VersionResult> {
  const {root, config, dryRun} = options;
  const repository = new GitRepository(root);
  const uncommitted = await repository.listUncommitted();
  if (uncommitted.length) {
    throw new Error(`The working tree has uncommitted changes:\n${uncommitted.join('\n')}`);
  }
  const superseded: VersionResult = {outcome: 'superseded', releases: [], skipped: []};
  // A dry run publishes nothing, so it works on any commit.
  const branch = dryRun ? undefined : await findReleaseBranch(repository, config.allowBranches);
  if (branch && (await repository.isBehind(REMOTE, branch))) {
    return superseded;
  }
  const plan = await planRelease(options);
  if (!plan.releases.length) {
    return {outcome: 'nothing', ...plan};
  }

  const tree = new WorkingTree(root);
  if (!branch) {
    await writeRelease(repository, tree, options, plan.releases);
    return {outcome: 'dry-run', ...plan};
  }
  const head = await repository.getHead();
  const tags: string[] = [];
  const undo = async () => {
    await repository.deleteTags(tags);
    await repository.restore(head);
    await tree.removeCreated();
  };
  try {
    const written = await writeRelease(repository, tree, options, plan.releases);
    await repository.stage(written);
    await repository.commit(buildMessage(plan.releases));
    for (const {tag} of plan.releases) {
      await repository.createTag(tag);
      tags.push(tag);
    }
    for (const {dir} of sortByDependencies(plan.releases)) {
      await runScript(root, dir, 'postversion');
    }
    await runScript(root, '.', 'postversion');
  } catch (err) {
    await undo();
    throw err;
  }
  try {
    await repository.push(REMOTE, branch, tags);
  } catch (err) {
    // Kept local tags would make a rerun consider these versions released.
    await undo();
    if (await repository.isBehind(REMOTE, branch).catch(() => false)) {
      return superseded;
    }
    throw err;
  }
  return {outcome: 'released', ...plan};
}

/** Writes the manifests, changelogs and lockfile of the release and returns their paths. */
async function writeRelease(
  repository: GitRepository,
  tree: WorkingTree,
  {root, config}: VersionReleaseOptions,
  releases: PlannedRelease[],
): Promise<string[]> {
  const written = await applyReleases({
    releases,
    files: tree,
    scripts: {runScript: (dir, name) => runScript(root, dir, name)},
    renderEntry: ({name, dir, tag, lastTag}) =>
      renderChangelogEntry({root, dir, name, tag, previousTag: lastTag}, config.changelogTypes),
  });
  if (await repository.isTracked(LOCKFILE)) {
    await updateLockfile(root);
    written.push(LOCKFILE);
  }
  return written;
}

/** The checked out branch, if it may be released from. */
async function findReleaseBranch(repository: GitRepository, allowed: string[]): Promise<string> {
  const branch = await repository.getBranch();
  if (!branch) {
    throw new Error('HEAD is detached; check out the branch to release');
  }
  if (allowed.length && !allowed.some((pattern) => path.posix.matchesGlob(branch, pattern))) {
    throw new Error(`Branch ${branch} is not in allowBranches: ${allowed.join(', ')}`);
  }
  return branch;
}

/** The release commit message, as lerna writes it. */
function buildMessage(releases: PlannedRelease[]): string {
  return [RELEASE_SUBJECT, '', ...releases.map(({tag}) => ` - ${tag}`)].join('\n');
}

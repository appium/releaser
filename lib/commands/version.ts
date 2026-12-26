import path from 'node:path';

import {applyReleases, type ReleaseScripts, runPostversionScripts} from '../apply/index.js';
import {renderChangelogEntry} from '../conventions/index.js';
import {WorkingTree} from '../files/index.js';
import {GitRepository} from '../git/index.js';
import {runScript, updateLockfile} from '../npm/index.js';
import type {Plan, PlannedRelease} from '../planning/index.js';
import {formatReleaseMessage, formatTag} from '../versions/index.js';
import {planRelease, type PlanReleaseOptions} from './plan.js';

export const REMOTE = 'origin';
const LOCKFILE = 'package-lock.json';

/** What to release, and whether to publish it. */
export interface VersionReleaseOptions extends Omit<PlanReleaseOptions, 'ref'> {
  /** Write the files, but leave committing, tagging and pushing out. */
  dryRun?: boolean;
}

/** The plan that was carried out, and how that ended; a superseded release has no plan. */
export interface VersionResult extends Plan {
  /** `superseded`: the remote branch has moved, so the run for its new head releases instead. */
  outcome: 'released' | 'dry-run' | 'nothing' | 'superseded';
}

/**
 * Versions the packages that need a release: writes manifests, lockfile and changelogs, then commits,
 * tags and pushes. A failure leaves the branch as it was.
 */
export function versionRelease(options: VersionReleaseOptions): Promise<VersionResult> {
  return versionCheckedRelease(options);
}

/** `versionRelease` with a say on the plan: `checkPlan` runs before anything is written and may throw. */
export async function versionCheckedRelease(
  options: VersionReleaseOptions,
  checkPlan?: (plan: Plan) => void,
): Promise<VersionResult> {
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
  checkPlan?.(plan);
  if (!plan.releases.length) {
    return {outcome: 'nothing', ...plan};
  }

  // The clean tree check skips untracked files, and e.g. a leftover changelog would get the entry twice.
  const untracked = await repository.listUntracked(plan.releases.map(({dir}) => `${dir}/CHANGELOG.md`));
  if (untracked.length) {
    throw new Error(`Untracked files would be overwritten, remove or commit them: ${untracked.join(', ')}`);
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
    await commitRelease(repository, tree, options, plan.releases, tags);
  } catch (err) {
    await undo();
    throw err;
  }
  return {outcome: await pushRelease(repository, branch, tags, undo), ...plan};
}

/** Writes, commits and tags the release, then runs `postversion`; `tags` collects the created ones. */
async function commitRelease(
  repository: GitRepository,
  tree: WorkingTree,
  options: VersionReleaseOptions,
  releases: PlannedRelease[],
  tags: string[],
): Promise<void> {
  const written = await writeRelease(repository, tree, options, releases);
  await repository.stage(written);
  await repository.commit(formatReleaseMessage(releases.map(({name, to}) => formatTag(name, to))));
  for (const {tag} of releases) {
    await repository.createTag(tag);
    tags.push(tag);
  }
  await runPostversionScripts(releases, createScripts(options.root));
}

/** Pushes the release commit and its tags, and undoes them if they did not arrive. */
async function pushRelease(
  repository: GitRepository,
  branch: string,
  tags: string[],
  undo: () => Promise<void>,
): Promise<'released' | 'superseded'> {
  const commit = await repository.getHead();
  try {
    await repository.push(REMOTE, branch, tags);
  } catch (err) {
    const behind = await repository.isBehind(REMOTE, branch).catch(() => undefined);
    // A failed push may still have arrived, e.g. if the connection dropped right after.
    if (behind !== undefined && (await repository.isFetched(commit))) {
      return 'released';
    }
    // Kept local tags would make a rerun consider these versions released.
    await undo();
    if (behind) {
      return 'superseded';
    }
    throw err;
  }
  return 'released';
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
    scripts: createScripts(root),
    renderEntry: ({name, dir, tag, lastTag}) => {
      const tagPrefix = formatTag(name, '', config.tagFormat);
      return renderChangelogEntry({root, dir, tagPrefix, tag, previousTag: lastTag}, config.changelogTypes);
    },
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

/** Serves the script port of `apply` with npm. */
function createScripts(root: string): ReleaseScripts {
  return {runScript: (dir, name) => runScript(root, dir, name)};
}

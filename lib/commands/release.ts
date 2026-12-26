import {GitRepository} from '../git/index.js';
import type {Plan} from '../planning/index.js';
import {assertDistTag, assertPrereleasesTagged, type PublishReport} from '../publishing/index.js';
import type {ReleasesReport} from '../releases/index.js';
import {formatTag, parseTagName, RELEASE_SUBJECT} from '../versions/index.js';
import {createGithubReleases} from './github-release.js';
import {publishPackages} from './publish.js';
import {REMOTE, versionCheckedRelease, type VersionReleaseOptions, type VersionResult} from './version.js';

/** What to release, and how to publish it. */
export interface ReleaseOptions extends VersionReleaseOptions {
  /** npm dist-tag; `latest` if unset. */
  distTag?: string;
}

/** How each step of a release went. */
export interface ReleaseResult {
  version: VersionResult;
  github: ReleasesReport;
  npm: PublishReport;
}

/**
 * Versions, creates the GitHub releases and publishes. Safe to run again: whatever an earlier run
 * left out is picked up. A dry run writes the versioned files, like `version`.
 */
export async function releasePackages(options: ReleaseOptions): Promise<ReleaseResult> {
  const {root, config, distTag, dryRun} = options;
  assertDistTag(distTag);
  const checkPlan = ({releases}: Plan) =>
    assertPrereleasesTagged(
      releases.filter((release) => !release.private).map(({to}) => to),
      distTag,
    );
  if (dryRun) {
    // Before the dry run of `version`, which leaves the tree changed.
    const npm = await publishPackages({root, config, distTag, dryRun});
    const github = await createGithubReleases({root, config, dryRun});
    const version = await versionCheckedRelease(options, checkPlan);
    return addPlanned({version, github, npm}, config.tagFormat);
  }
  let version = await versionCheckedRelease(options, checkPlan);
  if (version.outcome === 'superseded' && (await catchUpWithReleases(root))) {
    version = await versionCheckedRelease(options, checkPlan);
  }
  if (version.outcome === 'superseded') {
    return {version, github: {created: [], failed: []}, npm: {published: [], failed: [], untagged: []}};
  }
  // As with lerna, releases come first; a failed publish must not leave them out.
  const github = await createGithubReleases({root, config});
  const npm = await publishPackages({root, config, distTag});
  return {version, github, npm};
}

/**
 * Fast-forwards if the remote branch is only ahead by release commits, as when a run that failed to
 * publish is run again. Other commits get a run of their own.
 */
async function catchUpWithReleases(root: string): Promise<boolean> {
  const repository = new GitRepository(root);
  const branch = (await repository.getBranch()) as string;
  const isOnlyBehind = (await repository.isBehind(REMOTE, branch)) && (await repository.isFetched('HEAD'));
  if (!isOnlyBehind || (await repository.listFetchedSubjects()).some((subject) => subject !== RELEASE_SUBJECT)) {
    return false;
  }
  await repository.fastForward();
  await repository.fetchTags(REMOTE);
  return true;
}

/** Adds what the planned versions would bring to a dry run, in place of the ones they supersede. */
function addPlanned({version, github, npm}: ReleaseResult, tagFormat?: string): ReleaseResult {
  const names = new Set(version.releases.map(({name}) => name));
  const isKept = (spec: string) => !names.has(parseTagName(spec));
  const superseded = new Set(version.releases.map(({name, from}) => formatTag(name, from, tagFormat)));
  const tags = version.releases.map(({tag}) => tag);
  const publicSpecs = version.releases.filter((release) => !release.private).map(({name, to}) => formatTag(name, to));
  return {
    version,
    github: {...github, created: [...github.created.filter((tag) => !superseded.has(tag)), ...tags]},
    npm: {
      published: [...npm.published.filter(isKept), ...publicSpecs],
      failed: npm.failed.filter(({spec}) => isKept(spec)),
      untagged: npm.untagged.filter(isKept),
    },
  };
}

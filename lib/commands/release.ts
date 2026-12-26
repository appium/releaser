import type {Plan} from '../planning/index.js';
import {assertDistTag, type PublishReport} from '../publishing/index.js';
import type {ReleasesReport} from '../releases/index.js';
import {createGithubReleases} from './github-release.js';
import {publishPackages} from './publish.js';
import {type VersionReleaseOptions, type VersionResult, versionRelease} from './version.js';

export interface ReleaseOptions extends VersionReleaseOptions {
  /** npm dist-tag; `latest` if unset. */
  distTag?: string;
}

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
  const checkPlan = ({releases}: Plan) =>
    assertDistTag(
      releases.filter((release) => !release.private).map(({to}) => to),
      distTag,
    );
  if (dryRun) {
    // Before the dry run of `version`, which leaves the tree changed.
    const npm = await publishPackages({root, config, distTag, dryRun});
    const github = await createGithubReleases({root, dryRun});
    const version = await versionRelease(options, checkPlan);
    return addPlanned({version, github, npm});
  }
  const version = await versionRelease(options, checkPlan);
  if (version.outcome === 'superseded') {
    return {version, github: {created: [], failed: []}, npm: {published: [], failed: [], untagged: []}};
  }
  // As with lerna, releases come first; a failed publish must not leave them out.
  const github = await createGithubReleases({root});
  const npm = await publishPackages({root, config, distTag});
  return {version, github, npm};
}

/** Adds what the planned versions would bring to a dry run, in place of the ones they supersede. */
function addPlanned({version, github, npm}: ReleaseResult): ReleaseResult {
  const names = new Set(version.releases.map(({name}) => name));
  const isKept = (spec: string) => !names.has(spec.slice(0, spec.lastIndexOf('@')));
  const tags = version.releases.map(({tag}) => tag);
  const publicTags = version.releases.filter((release) => !release.private).map(({tag}) => tag);
  return {
    version,
    github: {...github, created: [...github.created.filter(isKept), ...tags]},
    npm: {
      published: [...npm.published.filter(isKept), ...publicTags],
      failed: npm.failed.filter(({spec}) => isKept(spec)),
      untagged: npm.untagged.filter(isKept),
    },
  };
}

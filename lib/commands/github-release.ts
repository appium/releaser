import {loadConfig, type ReleaserConfig} from '../config/index.js';
import {GitRepository} from '../git/index.js';
import {GitHubReleases} from '../github/index.js';
import {createMissingReleases, type ReleasesReport} from '../releases/index.js';
import {assertTagFormat} from '../versions/index.js';
import {readWorkspaces} from '../workspaces/index.js';

/** Creates the GitHub releases that the tags of the current versions lack. */
export async function createGithubReleases({
  root,
  config,
  dryRun,
}: {
  /** Repository root. */
  root: string;
  /** Read from the repository if unset. */
  config?: ReleaserConfig;
  /** Only report what is missing. */
  dryRun?: boolean;
}): Promise<ReleasesReport> {
  const repository = new GitRepository(root);
  const state = await readReleaseState(repository, config ?? (await loadConfig(root)));
  const changelogs = {readChangelog: (dir: string, tag: string) => repository.findFile(tag, `${dir}/CHANGELOG.md`)};
  return createMissingReleases({...state, changelogs, dryRun});
}

/** What the releases of `HEAD` are checked against. */
export async function readReleaseState(repository: GitRepository, {tagFormat}: ReleaserConfig) {
  const [workspaces, tags, url] = await Promise.all([
    readWorkspaces(repository.snapshot('HEAD')),
    repository.listTags(),
    repository.getRemoteUrl('origin'),
  ]);
  assertTagFormat(workspaces.length, tagFormat);
  return {workspaces, tags, tagFormat, host: new GitHubReleases(repository.root, url)};
}

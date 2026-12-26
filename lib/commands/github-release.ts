import {GitRepository} from '../git/index.js';
import {GitHubReleases} from '../github/index.js';
import {createMissingReleases, type ReleasesReport} from '../releases/index.js';
import {readWorkspaces} from '../workspaces/index.js';

/** Creates the GitHub releases that the tags of the current versions lack. */
export async function createGithubReleases({
  root,
  dryRun,
}: {
  /** Repository root. */
  root: string;
  /** Only report what is missing. */
  dryRun?: boolean;
}): Promise<ReleasesReport> {
  const repository = new GitRepository(root);
  const state = await readReleaseState(repository);
  const changelogs = {readChangelog: (dir: string, tag: string) => repository.findFile(tag, `${dir}/CHANGELOG.md`)};
  return createMissingReleases({...state, changelogs, dryRun});
}

/** What the releases of `HEAD` are checked against. */
export async function readReleaseState(repository: GitRepository) {
  const [workspaces, tags, url] = await Promise.all([
    readWorkspaces(repository.snapshot('HEAD')),
    repository.listTags(),
    repository.getRemoteUrl('origin'),
  ]);
  return {workspaces, tags, host: new GitHubReleases(repository.root, url)};
}

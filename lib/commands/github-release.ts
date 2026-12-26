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
  const [workspaces, tags, url] = await Promise.all([
    readWorkspaces(repository.snapshot('HEAD')),
    repository.listTags(),
    repository.getRemoteUrl('origin'),
  ]);
  const changelogs = {readChangelog: (dir: string, tag: string) => repository.findFile(tag, `${dir}/CHANGELOG.md`)};
  return createMissingReleases({workspaces, tags, changelogs, host: new GitHubReleases(root, url), dryRun});
}

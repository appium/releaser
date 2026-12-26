import type {ReleaserConfig} from '../config/index.js';
import {recommendBump} from '../conventions/index.js';
import type {GitRepository} from '../git/index.js';
import {detectChange, type ReleaseHistory} from '../planning/index.js';

/** Serves the planner's history port from git and the commit conventions. */
export function createHistory(
  repository: GitRepository,
  ref: string,
  {changelogTypes}: ReleaserConfig,
): ReleaseHistory {
  return {
    listChangedFiles: ({dir, since, ignore}) => repository.listChangedFiles({dir, ignore, from: since, to: ref}),
    listCommitSubjects: ({dir, since, ignore}) => repository.listCommitSubjects({dir, ignore, from: since, to: ref}),
    recommendBump: ({dir, since}) => recommendBump({root: repository.root, dir, from: since, to: ref}, changelogTypes),
  };
}

/** Tells whether a package at HEAD differs from a tag as far as releases care. */
export function createChangeCheck(repository: GitRepository, config: ReleaserConfig) {
  const history = createHistory(repository, 'HEAD', config);
  // Not by commits in `skipIfOnlyCommits` alone: they never cause a release, so it would stay blocked.
  return async (dir: string, tag: string): Promise<boolean> =>
    (await detectChange(history, config, {dir, since: tag})) === 'changed';
}

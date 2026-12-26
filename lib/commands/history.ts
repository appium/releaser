import type {ReleaserConfig} from '../config/index.js';
import {recommendBump} from '../conventions/index.js';
import type {GitRepository} from '../git/index.js';
import type {ReleaseHistory} from '../planning/index.js';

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

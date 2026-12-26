import type {ReleaserConfig} from '../config/index.js';
import {recommendBump} from '../conventions/index.js';
import {GitRepository} from '../git/index.js';
import {createPlan, type Plan, type ReleaseHistory} from '../planning/index.js';
import {readWorkspaces} from '../workspaces/index.js';

/** What to plan a release of, and how. */
export interface PlanReleaseOptions {
  /** Repository root. */
  root: string;
  config: ReleaserConfig;
  /** Commit to plan the release of. */
  ref?: string;
  preid?: string;
  graduate?: boolean;
  /** Plan versions that are already tagged, to replay past releases. */
  allowExistingTags?: boolean;
}

/** Plans the release of `ref`. Reads git objects only, so it needs no checkout. */
export async function planRelease(options: PlanReleaseOptions): Promise<Plan> {
  const {root, config, ref = 'HEAD', preid, graduate, allowExistingTags} = options;
  const repository = new GitRepository(root);
  if (await repository.isShallow()) {
    throw new Error('The clone is shallow; fetch the full history and tags first');
  }
  const [workspaces, tags, allTags] = await Promise.all([
    readWorkspaces(repository.snapshot(ref)),
    repository.listMergedTags(ref),
    repository.listTags(),
  ]);
  const history = createHistory(repository, ref, config);
  return createPlan({workspaces, tags, allTags, history, rules: config, preid, graduate, allowExistingTags});
}

/** Serves the planner's history port from git and the commit conventions. */
function createHistory(repository: GitRepository, ref: string, {changelogTypes}: ReleaserConfig): ReleaseHistory {
  return {
    listChangedFiles: ({dir, since, ignore}) => repository.listChangedFiles({dir, ignore, from: since, to: ref}),
    listCommitSubjects: ({dir, since, ignore}) => repository.listCommitSubjects({dir, ignore, from: since, to: ref}),
    recommendBump: ({dir, since}) => recommendBump({root: repository.root, dir, from: since, to: ref}, changelogTypes),
  };
}

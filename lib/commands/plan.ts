import type {ReleaserConfig} from '../config/index.js';
import {GitRepository} from '../git/index.js';
import {createPlan, type Plan} from '../planning/index.js';
import {assertTagFormat} from '../versions/index.js';
import {readWorkspaces} from '../workspaces/index.js';
import {createHistory} from './history.js';

/** What to plan a release of, and how. */
export interface PlanReleaseOptions {
  /** Repository root. */
  root: string;
  config: ReleaserConfig;
  /** Commit to plan the release of. */
  ref?: string;
  preid?: string;
  graduate?: boolean;
}

/** Plans the release of `ref`. Reads git objects only, so it needs no checkout. */
export function planRelease(options: PlanReleaseOptions): Promise<Plan> {
  return buildPlan(options, false);
}

/** Like `planRelease` for a release already tagged; only for `scripts/replay.mjs`, not public. */
export function planPastRelease(options: PlanReleaseOptions): Promise<Plan> {
  return buildPlan(options, true);
}

async function buildPlan(options: PlanReleaseOptions, allowExistingTags: boolean): Promise<Plan> {
  const {root, config, ref = 'HEAD', preid, graduate} = options;
  const repository = new GitRepository(root);
  if (await repository.isShallow()) {
    throw new Error('The clone is shallow; fetch the full history and tags first');
  }
  const [workspaces, tags, allTags] = await Promise.all([
    readWorkspaces(repository.snapshot(ref)),
    repository.listMergedTags(ref),
    repository.listTags(),
  ]);
  const {tagFormat} = config;
  assertTagFormat(workspaces.length, tagFormat);
  const history = createHistory(repository, ref, config);
  const input = {workspaces, tags, allTags, history, rules: config, tagFormat};
  return createPlan({...input, preid, graduate, allowExistingTags});
}

import semver from 'semver';

import {findLastTag, formatTag, getPrereleaseId, incrementVersion} from '../versions/index.js';
import {collectWithDependents, mapDependents} from '../workspaces/index.js';
import {detectChange} from './changes.js';
import type {Plan, PlannedRelease, PlanInput} from './types.js';

/** What a release would publish. */
export async function createPlan(input: PlanInput): Promise<Plan> {
  const {workspaces, tags, history, rules, tagFormat, preid, graduate} = input;
  if (preid === '') {
    throw new Error('The prerelease id must not be empty');
  }
  if (preid && graduate) {
    throw new Error('A prerelease id cannot be combined with graduation');
  }
  assertReleaseTagsReachable(input);
  const packages = await Promise.all(
    workspaces.map(async (workspace) => {
      const lastTag = findLastTag(workspace.name, tags, tagFormat);
      const change = await detectChange(history, rules, {dir: workspace.dir, since: lastTag});
      return {workspace, lastTag, change};
    }),
  );

  const candidates = packages
    .filter(({change, workspace}) => change === 'changed' || (graduate && getPrereleaseId(workspace.version)))
    .map(({workspace}) => workspace.name);
  const dependents = mapDependents(workspaces);
  const released = collectWithDependents(candidates, dependents);

  const releases = await Promise.all(
    packages
      .filter(({workspace}) => released.has(workspace.name))
      .map(async ({workspace, lastTag, change}): Promise<PlannedRelease> => {
        const {name, dir, version: from} = workspace;
        const {level, commits} = await history.recommendBump({dir, since: lastTag});
        const to = incrementVersion(from, level, graduate ? undefined : (preid ?? getPrereleaseId(from)));
        return {
          name,
          dir,
          private: workspace.private,
          from,
          to,
          tag: formatTag(name, to, tagFormat),
          lastTag,
          level,
          changed: change === 'changed',
          dependencies: [...workspace.dependencies.keys()].filter(
            (dependency) => released.has(dependency) && dependents.get(dependency)?.includes(name),
          ),
          commits,
        };
      }),
  );
  assertVersionsAdvance(releases);
  if (!input.allowExistingTags) {
    assertPlannedTagsFree(releases, input.allTags);
  }

  const skipped = packages
    .filter(({workspace, change}) => change === 'skipped' && !released.has(workspace.name))
    .map(({workspace}) => ({
      name: workspace.name,
      reason: `only ${rules.skipIfOnlyCommits.join(', ')} commits`,
    }));
  return {releases, skipped};
}

/** A rewritten history, e.g. a rebased branch, hides release tags and would cause extra releases. */
function assertReleaseTagsReachable({workspaces, tags, allTags, tagFormat}: PlanInput): void {
  const reachable = new Set(tags);
  const existing = new Set(allTags);
  const unreachable = workspaces
    .map(({name, version}) => formatTag(name, version, tagFormat))
    .filter((tag) => existing.has(tag) && !reachable.has(tag));
  if (unreachable.length) {
    throw new Error(
      `Release tags of current versions are not in the history being released: ${unreachable.join(', ')}. ` +
        'Was the branch rebased? Move the tags to the rewritten release commits.',
    );
  }
}

/** A prerelease id sorting below the current one would move backwards, behind the last tag. */
function assertVersionsAdvance(releases: PlannedRelease[]): void {
  const backwards = releases
    .filter(({from, to}) => !semver.gt(to, from))
    .map(({name, from, to}) => `${name} ${from} -> ${to}`);
  if (backwards.length) {
    throw new Error(
      `Versions would not increase: ${backwards.join(', ')}. Does the prerelease id sort below the current one?`,
    );
  }
}

/** A version tagged elsewhere would only fail once the release tries to tag or publish it. */
function assertPlannedTagsFree(releases: PlannedRelease[], allTags: string[]): void {
  const existing = new Set(allTags);
  const taken = releases.map(({tag}) => tag).filter((tag) => existing.has(tag));
  if (taken.length) {
    throw new Error(
      `Tags of the planned versions already exist: ${taken.join(', ')}. Is the checkout behind, or were they released from another branch?`,
    );
  }
}

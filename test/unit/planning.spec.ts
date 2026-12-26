import assert from 'node:assert/strict';
import {describe, it} from 'node:test';

import {createPlan, type PlanInput, type ReleaseHistory} from '../../lib/planning/index.js';
import type {Workspace} from '../../lib/workspaces/index.js';

const RULES = {ignoreChanges: [], skipIfOnlyCommits: ['chore(deps-dev)']};

function createWorkspace(name: string, version = '1.0.0', dependencies: [string, string][] = []): Workspace {
  return {name, dir: name, version, private: false, dependencies: new Map(dependencies)};
}

/** A history where `commits` maps a package to the subjects made since its last release. */
function createHistory(commits: Record<string, string[]>): ReleaseHistory {
  return {
    listChangedFiles: async ({dir}) => (commits[dir] ? [`${dir}/index.js`] : []),
    listCommitSubjects: async ({dir}) => commits[dir] ?? [],
    recommendBump: async ({dir}) => ({
      level: commits[dir]?.some((subject) => subject.startsWith('feat')) ? 'minor' : 'patch',
      commits: commits[dir] ?? [],
    }),
  };
}

type Input = Omit<PlanInput, 'rules' | 'history' | 'allTags'> & {allTags?: string[]};

function planVersions({allTags, ...input}: Input, commits: Record<string, string[]>) {
  const full = {...input, allTags: allTags ?? input.tags, rules: RULES, history: createHistory(commits)};
  return createPlan(full).then(({releases, skipped}) => ({
    releases: releases.map(({name, to}) => `${name}@${to}`),
    skipped: skipped.map(({name}) => name),
  }));
}

describe('planning', function () {
  const workspaces = [createWorkspace('a'), createWorkspace('b', '1.0.0', [['a', '^1.0.0']]), createWorkspace('c')];
  const tags = ['a@1.0.0', 'b@1.0.0', 'c@1.0.0'];

  it('should release changed packages and their dependents', async function () {
    const {releases} = await planVersions({workspaces, tags}, {a: ['feat: x']});
    assert.deepEqual(releases, ['a@1.1.0', 'b@1.0.1']);
  });

  it('should skip a package with only skippable commits', async function () {
    const plan = await planVersions({workspaces, tags}, {c: ['chore(deps-dev): bump']});
    assert.deepEqual(plan, {releases: [], skipped: ['c']});
  });

  it('should still release a skipped package as a dependent', async function () {
    const plan = await planVersions({workspaces, tags}, {a: ['fix: x'], b: ['chore(deps-dev): bump']});
    assert.deepEqual(plan, {releases: ['a@1.0.1', 'b@1.0.1'], skipped: []});
  });

  it('should not count changes made by release commits', async function () {
    const plan = await planVersions({workspaces, tags}, {c: ['chore: publish']});
    assert.deepEqual(plan, {releases: [], skipped: []});
  });

  it('should release prereleases with an id and keep existing ones', async function () {
    const prereleased = [createWorkspace('a', '2.0.0-beta.0'), createWorkspace('c')];
    const commits = {a: ['fix: x'], c: ['fix: y']};
    const input = {workspaces: prereleased, tags: ['a@2.0.0-beta.0', 'c@1.0.0']};
    assert.deepEqual((await planVersions(input, commits)).releases, ['a@2.0.0-beta.1', 'c@1.0.1']);
    assert.deepEqual((await planVersions({...input, preid: 'rc'}, commits)).releases, ['a@2.0.0-rc.0', 'c@1.0.1-rc.0']);
  });

  it('should reject a prerelease id that moves a version backwards', async function () {
    const input = {workspaces: [createWorkspace('a', '2.0.0-rc.0')], tags: ['a@2.0.0-rc.0'], preid: 'beta'};
    await assert.rejects(planVersions(input, {a: ['fix: x']}), /not increase: a 2\.0\.0-rc\.0 -> 2\.0\.0-beta\.0\./);
  });

  it('should graduate unchanged prereleases', async function () {
    const prereleased = [createWorkspace('a', '2.0.0-beta.0')];
    const input = {workspaces: prereleased, tags: ['a@2.0.0-beta.0'], graduate: true};
    assert.deepEqual((await planVersions(input, {})).releases, ['a@2.0.0']);
  });

  it('should reject an unreachable tag of a current version', async function () {
    const input = {workspaces, tags: ['b@1.0.0', 'c@1.0.0'], allTags: tags};
    await assert.rejects(planVersions(input, {}), /not in the history being released: a@1\.0\.0\./);
  });

  it('should ignore unreachable tags of other versions', async function () {
    const plan = await planVersions({workspaces, tags, allTags: [...tags, 'a@0.9.0-beta.0', 'a@1.1.0']}, {});
    assert.deepEqual(plan, {releases: [], skipped: []});
  });

  it('should reject a planned version that is already tagged', async function () {
    const input = {workspaces, tags, allTags: [...tags, 'a@1.1.0']};
    await assert.rejects(planVersions(input, {a: ['feat: x']}), /already exist: a@1\.1\.0\./);
    const {releases} = await planVersions({...input, allowExistingTags: true}, {a: ['feat: x']});
    assert.deepEqual(releases, ['a@1.1.0', 'b@1.0.1']);
  });

  it('should reject an empty prerelease id', async function () {
    await assert.rejects(planVersions({workspaces, tags, preid: ''}, {}), /must not be empty/);
  });

  it('should reject graduation with a prerelease id', async function () {
    await assert.rejects(planVersions({workspaces, tags, preid: 'beta', graduate: true}, {}), /cannot be combined/);
  });
});

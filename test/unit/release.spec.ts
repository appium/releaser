import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {afterEach, beforeEach, describe, it} from 'node:test';
import {promisify} from 'node:util';

import {runCli} from '../../lib/cli/index.js';
import {publishPackages, type ReleaseOptions, releasePackages} from '../../lib/commands/index.js';
import {parseConfig} from '../../lib/config/index.js';
import {FakeGh} from './helpers/gh.js';
import {FakeRegistry} from './helpers/registry.js';
import {TestRepo} from './helpers/repo.js';

const execFileAsync = promisify(execFile);

// npm, git and gh are all run for real, against a fake registry and a fake `gh`.
describe('release', function () {
  const config = parseConfig({schemaRev: 1, allowBranches: ['main']});
  let repo: TestRepo;
  let registry: FakeRegistry;
  let gh: FakeGh;

  const release = (options: Partial<ReleaseOptions> = {}) => releasePackages({root: repo.root, config, ...options});
  const publish = () => publishPackages({root: repo.root, config});
  const runGit = async (...args: string[]) => (await repo.runGit(...args)).trim();

  beforeEach(async function () {
    registry = await FakeRegistry.start();
    gh = await FakeGh.install();
    repo = await TestRepo.create();
    // `b` sorts before its dependency by name, so that publishing has to reorder them.
    await repo.addPackage('z', {});
    await repo.addPackage('b', {dependencies: {z: '^1.0.0'}});
    await repo.addPackage('c', {});
    await execFileAsync('npm', ['install', '--package-lock-only', '--no-audit', '--no-fund'], {cwd: repo.root});
    await repo.commit('chore: init');
    await repo.tag('z@1.0.0', 'b@1.0.0', 'c@1.0.0');
    for (const name of ['z', 'b', 'c']) {
      registry.add(name, '1.0.0');
    }
    await repo.change('z', 'feat: add something');
    await repo.addRemote();
  });

  afterEach(async function () {
    await gh.remove();
    await registry.stop();
    await repo.remove();
  });

  it('should version, release on GitHub and publish, dependencies first', async function () {
    const {version, github, npm} = await release();
    assert.equal(version.outcome, 'released');
    // `c` has not changed, but its current version lacks a release.
    assert.deepEqual(github.created.toSorted(), ['b@1.0.1', 'c@1.0.0', 'z@1.1.0']);
    assert.deepEqual(npm, {published: ['z@1.1.0', 'b@1.0.1'], failed: [], untagged: []});
    assert.deepEqual(registry.published, ['z@1.1.0', 'b@1.0.1']);
    assert.deepEqual(registry.getDistTags('z'), {latest: '1.1.0'});
    const {notes, prerelease} = (await gh.readReleases())['z@1.1.0'];
    assert.match(notes, /^## \[1\.1\.0\][\s\S]+\* add something/);
    assert.equal(prerelease, false);

    const again = await release();
    assert.equal(again.version.outcome, 'nothing');
    assert.deepEqual([again.github.created, again.npm.published], [[], []]);
  });

  it('should publish on a later run what failed to, leaving out dependents meanwhile', async function () {
    registry.failPublish('z', {status: 500, error: 'down'});
    const {github, npm} = await release();
    assert.equal(github.created.length, 3);
    assert.deepEqual(
      npm.failed.map(({spec}) => spec),
      ['z@1.1.0', 'b@1.0.1'],
    );
    assert.equal(npm.failed[1].reason, 'a dependency was not published');
    assert.deepEqual(registry.published, []);

    const again = await release();
    assert.equal(again.version.outcome, 'nothing');
    assert.deepEqual(again.npm.published, ['z@1.1.0', 'b@1.0.1']);
  });

  it('should wait for a version that npm has accepted already', async function () {
    const error = 'You cannot publish over the previously staged version 1.1.0.';
    registry.failPublish('z', {status: 403, error, accepted: true});
    const {npm} = await release();
    assert.deepEqual(npm.published, ['z@1.1.0', 'b@1.0.1']);
  });

  it('should try again after a conflict in the transparency log', async function () {
    registry.failPublish('z', {status: 400, error: 'TLOG_CREATE_ENTRY_ERROR'});
    const {npm} = await release();
    assert.deepEqual(npm.published, ['z@1.1.0', 'b@1.0.1']);
    assert.deepEqual(registry.published, ['z@1.1.0', 'b@1.0.1']);
  });

  it('should not publish other code under a tagged version', async function () {
    await release();
    await repo.addPackage('c', {version: '1.0.1'});
    await repo.commit('chore: set a version by hand');
    await repo.tag('c@1.0.1');
    await repo.change('c', 'fix: more');
    const {published, failed} = await publish();
    assert.deepEqual(published, []);
    assert.match(failed[0].reason, /changed since the tag c@1\.0\.1/);
  });

  it('should leave out a package that was never released', async function () {
    await repo.addPackage('d', {});
    await repo.commit('chore: add d');
    assert.deepEqual(await publish(), {published: [], failed: [], untagged: ['d@1.0.0']});
  });

  it('should publish nothing from a modified tree', async function () {
    await repo.write('packages/z/index.js', '// wip\n');
    await assert.rejects(publish(), /uncommitted changes/);
  });

  it('should only report in a dry run', async function () {
    const {version, github, npm} = await release({dryRun: true});
    assert.equal(version.outcome, 'dry-run');
    assert.deepEqual(github.created.toSorted(), ['b@1.0.1', 'c@1.0.0', 'z@1.1.0']);
    assert.deepEqual(npm.published.toSorted(), ['b@1.0.1', 'z@1.1.0']);
    assert.deepEqual(registry.published, []);
    assert.deepEqual(await gh.readReleases(), {});
  });

  it('should need a dist-tag to release prereleases', async function () {
    const head = await runGit('rev-parse', 'HEAD');
    await assert.rejects(release({preid: 'beta'}), /dist-tag, pass --tag: /);
    assert.equal(await runGit('rev-parse', 'HEAD'), head);
    assert.equal(await runGit('status', '--porcelain'), '');

    await release({preid: 'beta', distTag: 'beta'});
    assert.deepEqual(registry.getDistTags('z'), {latest: '1.0.0', beta: '1.1.0-beta.0'});
    assert.equal((await gh.readReleases())['z@1.1.0-beta.0'].prerelease, true);
  });

  it('should print what happened and hand it to later job steps', async function (t) {
    const dir = await mkdtemp(path.join(tmpdir(), 'releaser-output-'));
    const file = path.join(dir, 'output');
    t.after(async () => {
      delete process.env.GITHUB_OUTPUT;
      await rm(dir, {recursive: true, force: true});
    });
    process.env.GITHUB_OUTPUT = file;
    const log = t.mock.method(console, 'log', () => {});
    const printed = () => String(log.mock.calls.at(-1)?.arguments[0]);
    const run = (...args: string[]) => runCli([...args, '--cwd', repo.root]);

    registry.failPublish('z', {status: 500, error: 'down'});
    assert.equal(await run('release'), 1);
    assert.match(printed(), /Created GitHub releases:[\s\S]+Failed to publish z@1\.1\.0/);
    assert.equal(await run('plan', '--json'), 0);
    assert.deepEqual(JSON.parse(printed()).pendingPublish, ['z@1.1.0', 'b@1.0.1']);
    assert.equal(await run('publish', '--json'), 0);
    assert.deepEqual(JSON.parse(printed()).published, ['z@1.1.0', 'b@1.0.1']);

    const outputs = (await readFile(file, 'utf8')).trim().split('\n');
    assert.deepEqual(outputs.slice(-2), ['packages=["z","b"]', 'published=["z@1.1.0","b@1.0.1"]']);
    assert.equal(outputs[0], 'versioned=["b@1.0.1","z@1.1.0"]');
  });
});

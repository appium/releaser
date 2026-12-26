import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {access, mkdtemp, readFile, rm} from 'node:fs/promises';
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

  it('should lend the root license to packages without one', async function () {
    await repo.write('LICENSE', 'root license\n');
    await repo.write('packages/b/LICENSE.md', 'own license\n');
    await repo.commit('chore: license');
    await repo.runGit('push', '--quiet', 'origin', 'main');
    await release();
    assert.ok(registry.tarballs.get('z@1.1.0')?.includes('package/LICENSE'));
    assert.ok(registry.tarballs.get('b@1.0.1')?.includes('package/LICENSE.md'));
    assert.ok(!registry.tarballs.get('b@1.0.1')?.includes('package/LICENSE'));
    await assert.rejects(access(path.join(repo.root, 'packages/z/LICENSE')), {code: 'ENOENT'});
  });

  it('should carry on when run again from before its own release commit', async function () {
    const head = await runGit('rev-parse', 'HEAD');
    registry.failPublish('z', {status: 500, error: 'down'});
    await release();
    const released = await runGit('rev-parse', 'HEAD');
    // As a job that is run again: the old commit is checked out, and the tags have to be fetched.
    await runGit('reset', '--quiet', '--hard', head);
    await runGit('tag', '--delete', 'z@1.1.0', 'b@1.0.1');

    const {version, npm} = await release();
    assert.equal(version.outcome, 'nothing');
    assert.equal(await runGit('rev-parse', 'HEAD'), released);
    assert.deepEqual(npm.published, ['z@1.1.0', 'b@1.0.1']);
  });

  it('should leave other new commits to their own run', async function () {
    const head = await runGit('rev-parse', 'HEAD');
    await release();
    await repo.change('c', 'fix: later');
    await repo.runGit('push', '--quiet', 'origin', 'main');
    await runGit('reset', '--quiet', '--hard', head);
    assert.equal((await release()).version.outcome, 'superseded');
    assert.equal(await runGit('rev-parse', 'HEAD'), head);
  });

  it('should say why npm refused, without waiting', async function () {
    registry.add('z', '2.0.0');
    await release();
    const {npm} = await release();
    assert.match(npm.failed[0].reason, /Cannot implicitly apply the "latest" tag/);
  });

  it('should publish stable versions while a prerelease lacks a dist-tag', async function () {
    registry.failPublish('z', {status: 500, error: 'down'});
    await release({preid: 'beta', distTag: 'beta'});
    await repo.change('c', 'fix: stable');
    await repo.runGit('push', '--quiet', 'origin', 'main');

    const {version, npm} = await release();
    assert.equal(version.outcome, 'released');
    assert.deepEqual(npm.published, ['c@1.0.1']);
    assert.deepEqual(
      npm.failed.map(({spec}) => spec),
      ['z@1.1.0-beta.0', 'b@1.0.1-beta.0'],
    );
    assert.match(npm.failed[0].reason, /needs a dist-tag/);
  });

  it('should refuse a dist-tag that npm would, before anything happens', async function () {
    const head = await runGit('rev-parse', 'HEAD');
    for (const distTag of ['v1', 'next!']) {
      await assert.rejects(release({distTag}), /Invalid dist-tag/);
    }
    assert.equal(await runGit('rev-parse', 'HEAD'), head);
  });

  it('should word a dry run as one also with nothing to version', async function (t) {
    registry.failPublish('z', {status: 500, error: 'down'});
    await release();
    const log = t.mock.method(console, 'log', () => {});
    assert.equal(await runCli(['release', '--dry-run', '--cwd', repo.root]), 0);
    assert.match(String(log.mock.calls[0].arguments[0]), /Packages to publish:\n - z@1\.1\.0/);
    assert.match(String(log.mock.calls[0].arguments[0]), /No GitHub releases are missing/);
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
    assert.deepEqual(outputs.slice(-3), ['packages=["z","b"]', 'assets={}', 'published=["z@1.1.0","b@1.0.1"]']);
    assert.equal(outputs[0], 'versioned=["b@1.0.1","z@1.1.0"]');
  });
});

describe('release of a repository without workspaces', function () {
  const config = parseConfig({schemaRev: 1, ignoreChanges: ['test/**']});
  const released = '## [1.0.0](https://example.com/compare/v0.9.0...v1.0.0) (2026-01-01)';
  let repo: TestRepo;
  let registry: FakeRegistry;
  let gh: FakeGh;

  beforeEach(async function () {
    registry = await FakeRegistry.start();
    gh = await FakeGh.install();
    repo = await TestRepo.create();
    const scripts = Object.fromEntries(
      ['preversion', 'version', 'postversion'].map((name) => [name, `echo ${name} >> scripts.log`]),
    );
    await repo.writeJson('package.json', {name: '@scope/solo', version: '1.0.0', scripts});
    await repo.write('CHANGELOG.md', `${released}\n\n* the first one\n`);
    await repo.commit('chore: init');
    await repo.tag('@scope/solo@1.0.0');
    registry.add('@scope/solo', '1.0.0');
    await repo.addRemote();
  });

  afterEach(async function () {
    await gh.remove();
    await registry.stop();
    await repo.remove();
  });

  it('should release the root package', async function () {
    const release = () => releasePackages({root: repo.root, config});
    await repo.write('test/a.spec.js', '// a test\n');
    await repo.commit('test: add a test');
    assert.equal((await release()).version.outcome, 'nothing');

    await repo.write('index.js', '// a feature\n');
    await repo.commit('feat: add something');
    const {version, github, npm} = await release();
    assert.equal(version.outcome, 'released');
    assert.deepEqual(github.created, ['@scope/solo@1.1.0']);
    assert.deepEqual(npm, {published: ['@scope/solo@1.1.0'], failed: [], untagged: []});
    assert.equal(JSON.parse(await repo.read('package.json')).version, '1.1.0');
    assert.equal(await repo.read('scripts.log'), 'preversion\nversion\npostversion\n');
    const changelog = await repo.read('CHANGELOG.md');
    assert.ok(changelog.indexOf('add something') < changelog.indexOf(released));
    assert.match(changelog, /the first one/);
    assert.match((await gh.readReleases())['@scope/solo@1.1.0'].notes, /add something/);
    assert.equal((await repo.runGit('log', '-1', '--format=%B')).trim(), 'chore: publish\n\n - @scope/solo@1.1.0');

    assert.equal((await release()).version.outcome, 'nothing');
  });

  it('should tag as `tagFormat` says, and keep `name@version` elsewhere', async function () {
    const custom = parseConfig({schemaRev: 1, tagFormat: 'v{version}'});
    await repo.tag('v1.0.0');
    await repo.runGit('push', '--quiet', 'origin', 'v1.0.0');
    await repo.write('index.js', '// a feature\n');
    await repo.commit('feat: add something');

    const planned = await releasePackages({root: repo.root, config: custom, dryRun: true});
    assert.deepEqual(planned.github.created, ['v1.1.0']);
    assert.deepEqual(planned.npm.published, ['@scope/solo@1.1.0']);
    await repo.runGit('checkout', '--quiet', '--', '.');

    const release = () => releasePackages({root: repo.root, config: custom});
    const {version, github, npm} = await release();
    assert.equal(version.outcome, 'released');
    assert.deepEqual(github.created, ['v1.1.0']);
    assert.deepEqual(npm, {published: ['@scope/solo@1.1.0'], failed: [], untagged: []});
    assert.equal((await repo.runGit('tag', '--points-at', 'HEAD')).trim(), 'v1.1.0');
    assert.equal((await repo.runGit('log', '-1', '--format=%B')).trim(), 'chore: publish\n\n - @scope/solo@1.1.0');
    assert.match(await repo.read('CHANGELOG.md'), /compare\/v1\.0\.0\.\.\.v1\.1\.0/);
    assert.match((await gh.readReleases())['v1.1.0'].notes, /add something/);

    assert.equal((await release()).version.outcome, 'nothing');
  });
});

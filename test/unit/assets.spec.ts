import assert from 'node:assert/strict';
import {mkdir, mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {afterEach, beforeEach, describe, it} from 'node:test';
import {pathToFileURL} from 'node:url';

import {runCli} from '../../lib/cli/index.js';
import {createGithubReleases, uploadAssets} from '../../lib/commands/index.js';
import {parseConfig} from '../../lib/config/index.js';
import {FakeGh} from './helpers/gh.js';
import {FakeRegistry} from './helpers/registry.js';
import {TestRepo} from './helpers/repo.js';

// git, gh and the file system are all used for real, against a fake `gh`.
describe('assets', function () {
  const assets = {a: ['packages/a/out/a-v{version}.apk', 'packages/a/out/a-test.apk']};
  const config = parseConfig({schemaRev: 1, assets});
  let repo: TestRepo;
  let gh: FakeGh;

  const upload = () => uploadAssets({root: repo.root, config});
  const listNames = (files: {file: string}[]) => files.map(({file}) => file.split('/').at(-1));
  const readAssets = async () => (await gh.readReleases())['a@1.0.0'].assets;

  beforeEach(async function () {
    gh = await FakeGh.install();
    repo = await TestRepo.create();
    await repo.addPackage('a', {});
    await repo.writeJson('releaser.config.json', {schemaRev: 1, assets});
    await repo.write('.gitignore', 'out/\n');
    await repo.commit('chore: init');
    await repo.tag('a@1.0.0');
    await repo.addRemote();
    await createGithubReleases({root: repo.root});
    // Build outputs.
    await repo.write('packages/a/out/a-v1.0.0.apk', 'server');
    await repo.write('packages/a/out/a-test.apk', 'test');
  });

  afterEach(async function () {
    await gh.remove();
    await repo.remove();
  });

  it('should add on a later run what failed to upload', async function () {
    await gh.failUpload('a-test.apk');
    const first = await upload();
    assert.deepEqual(listNames(first.uploaded), ['a-v1.0.0.apk']);
    assert.match(first.failed[0].reason, /a-test\.apk: [\s\S]*HTTP 502/);

    // The leftover of the failed upload is replaced, the complete asset is left alone.
    const second = await upload();
    assert.deepEqual([listNames(second.uploaded), second.failed], [['a-test.apk'], []]);
    assert.deepEqual(await readAssets(), [
      {name: 'a-v1.0.0.apk', state: 'uploaded'},
      {name: 'a-test.apk', state: 'uploaded'},
    ]);
    assert.deepEqual(await upload(), {uploaded: [], failed: []});
  });

  it('should upload from a shallow clone only if its HEAD is the tagged commit', async function (t) {
    const config = parseConfig({schemaRev: 1, assets, skipIfOnlyCommits: ['chore(deps-dev)']});
    await repo.change('a', 'fix: more');
    await repo.change('a', 'chore(deps-dev): bump', 'other.js');
    await repo.runGit('push', '--quiet', 'origin', 'main');
    const uploadFrom = async (...args: string[]) => {
      const root = await mkdtemp(path.join(tmpdir(), 'releaser-shallow-'));
      t.after(() => rm(root, {recursive: true, force: true}));
      const url = pathToFileURL((await repo.runGit('remote', 'get-url', 'origin')).trim()).href;
      await repo.runGit('clone', '--quiet', '--depth', '1', ...args, url, root);
      await repo.runGit('-C', root, 'fetch', '--quiet', '--depth', '1', 'origin', 'tag', 'a@1.0.0');
      await mkdir(path.join(root, 'packages/a/out'), {recursive: true});
      await writeFile(path.join(root, 'packages/a/out/a-test.apk'), 'test');
      return uploadAssets({root, config, dryRun: true});
    };
    // The last commit alone would not count as a change.
    const ahead = await uploadFrom('--branch', 'main');
    assert.match(ahead.failed.at(-1)?.reason ?? '', /shallow/);
    assert.deepEqual(ahead.uploaded, []);
    assert.deepEqual(listNames((await uploadFrom('--branch', 'a@1.0.0')).uploaded), ['a-test.apk']);
  });

  it('should take a config from elsewhere, newer than the checkout', async function (t) {
    const dir = await mkdtemp(path.join(tmpdir(), 'releaser-config-'));
    t.after(() => rm(dir, {recursive: true, force: true}));
    const file = path.join(dir, 'releaser.config.json');
    await writeFile(file, JSON.stringify({schemaRev: 1, assets: {...assets, addedLater: ['x.apk']}}));
    await repo.runGit('rm', '--quiet', 'releaser.config.json');
    await repo.commit('chore: a checkout from before the config');
    t.mock.method(console, 'log', () => {});
    const args = ['upload-assets', '--package', 'a', '--cwd', repo.root, '--config', file];
    assert.equal(await runCli(args), 0);
    assert.equal((await readAssets())?.length, 2);
  });

  it('should not upload a build of other code than the tagged one', async function () {
    await repo.change('a', 'fix: more');
    const {uploaded, failed} = await upload();
    assert.deepEqual(uploaded, []);
    assert.match(failed[0].reason, /changed since a@1\.0\.0/);
    assert.equal(await readAssets(), undefined);
  });

  it('should only list the files in a dry run, and exit with 1 if one is missing', async function (t) {
    const log = t.mock.method(console, 'log', () => {});
    assert.equal(await runCli(['upload-assets', '--package', 'a', '--dry-run', '--cwd', repo.root]), 0);
    assert.match(String(log.mock.calls[0].arguments[0]), /to upload:\n[\s\S]*a@1\.0\.0: packages\/a\/out\/a-test\.apk/);
    assert.equal(await readAssets(), undefined);

    await repo.runGit('clean', '-qfdX');
    assert.equal(await runCli(['upload-assets', '--cwd', repo.root]), 1);
    assert.match(String(log.mock.calls[1].arguments[0]), /no file matches packages\/a\/out\/a-v1\.0\.0\.apk/);
  });

  it('should have `plan --json` list the releases lacking assets', async function (t) {
    const registry = await FakeRegistry.start();
    registry.add('a', '1.0.0');
    const output = `${repo.root}/.git/step-output`;
    process.env.GITHUB_OUTPUT = output;
    t.after(async () => {
      delete process.env.GITHUB_OUTPUT;
      await registry.stop();
    });
    const log = t.mock.method(console, 'log', () => {});
    assert.equal(await runCli(['plan', '--json', '--cwd', repo.root]), 0);
    const {missingAssets} = JSON.parse(String(log.mock.calls[0].arguments[0]));
    assert.deepEqual(missingAssets, [
      {name: 'a', tag: 'a@1.0.0', patterns: ['packages/a/out/a-v1.0.0.apk', 'packages/a/out/a-test.apk']},
    ]);
    assert.match(await repo.read('.git/step-output'), /^assets=\{"a":"a@1\.0\.0"\}$/m);

    await upload();
    assert.equal(await runCli(['plan', '--json', '--cwd', repo.root]), 0);
    assert.deepEqual(JSON.parse(String(log.mock.calls[1].arguments[0])).missingAssets, []);
  });
});

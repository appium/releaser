import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {access, chmod, mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {afterEach, beforeEach, describe, it} from 'node:test';
import {promisify} from 'node:util';

import {versionRelease} from '../../lib/commands/index.js';
import {parseConfig} from '../../lib/config/index.js';
import {TestRepo} from './helpers/repo.js';

const execFileAsync = promisify(execFile);

// The adapters run against a real repository and remote here.
describe('version', function () {
  const config = parseConfig({schemaRev: 1, allowBranches: ['main']});
  let repo: TestRepo;
  let remote: string;

  const release = (dryRun?: boolean) => versionRelease({root: repo.root, config, dryRun});
  const runGit = async (...args: string[]) => (await repo.runGit(...args)).trim();
  const readRemote = async (...args: string[]) =>
    (await execFileAsync('git', args, {cwd: remote})).stdout.trim().split('\n');
  const readHook = (script: string) => `echo "$npm_package_name ${script} $npm_package_version" >> ../../hooks.log`;

  async function addScripts(dir: string, scripts: Record<string, string>): Promise<void> {
    const file = `packages/${dir}/package.json`;
    await repo.writeJson(file, {...JSON.parse(await repo.read(file)), scripts});
    await repo.commit('chore: add scripts');
    await runGit('push', '--quiet', 'origin', 'main');
  }

  /** Checks that a failed release left nothing behind. */
  async function assertUntouched(head: string): Promise<void> {
    assert.equal(await runGit('rev-parse', 'HEAD'), head);
    assert.equal(await runGit('status', '--porcelain', '--', 'packages'), '');
    assert.equal(await runGit('tag'), 'a@1.0.0\nb@1.0.0');
  }

  beforeEach(async function () {
    repo = await TestRepo.create();
    await repo.addPackage('a', {});
    await repo.addPackage('b', {dependencies: {a: '^1.0.0'}});
    // Only workspaces, so no registry is needed.
    await execFileAsync('npm', ['install', '--package-lock-only', '--no-audit', '--no-fund'], {cwd: repo.root});
    await repo.commit('chore: init');
    await repo.tag('a@1.0.0', 'b@1.0.0');
    await repo.change('a', 'feat: add something');
    remote = await repo.addRemote();
  });

  afterEach(async function () {
    await repo.remove();
  });

  it('should commit, tag and push the release', async function () {
    const {outcome, releases} = await release();
    assert.equal(outcome, 'released');
    assert.deepEqual(
      releases.map(({tag}) => tag),
      ['a@1.1.0', 'b@1.0.1'],
    );
    assert.equal(await runGit('log', '-1', '--format=%B'), 'chore: publish\n\n - a@1.1.0\n - b@1.0.1');
    assert.equal(await runGit('cat-file', '-t', 'a@1.1.0'), 'tag');
    assert.deepEqual(JSON.parse(await repo.read('packages/b/package.json')).dependencies, {a: '^1.1.0'});
    const lockfile = JSON.parse(await repo.read('package-lock.json'));
    assert.equal(lockfile.packages['packages/a'].version, '1.1.0');
    const changelog = await repo.read('packages/a/CHANGELOG.md');
    assert.match(changelog, /## \[1\.1\.0\]\(\S*compare\/a@1\.0\.0\.\.\.a@1\.1\.0\)[\s\S]+\* add something/);
    assert.match(await repo.read('packages/b/CHANGELOG.md'), /Version bump only for package b/);
    assert.equal(await runGit('status', '--porcelain'), '');
    assert.deepEqual(await readRemote('rev-parse', 'main'), [await runGit('rev-parse', 'HEAD')]);
    assert.deepEqual(await readRemote('tag'), ['a@1.0.0', 'a@1.1.0', 'b@1.0.0', 'b@1.0.1']);

    assert.equal((await release()).outcome, 'nothing');
  });

  it('should run each script once, and commit what the scripts stage', async function () {
    await addScripts('a', {
      preversion: readHook('preversion'),
      version: `${readHook('version')} && echo "$npm_package_version" > version.txt && git add version.txt`,
      postversion: readHook('postversion'),
    });
    await release();
    assert.deepEqual((await repo.read('hooks.log')).trim().split('\n'), [
      'a preversion 1.0.0',
      'a version 1.1.0',
      'a postversion 1.1.0',
    ]);
    assert.equal(await runGit('show', 'HEAD:packages/a/version.txt'), '1.1.0');
  });

  it('should only write the files in a dry run, on any commit', async function () {
    await runGit('checkout', '--quiet', '--detach');
    const head = await runGit('rev-parse', 'HEAD');
    assert.equal((await release(true)).outcome, 'dry-run');
    assert.equal(JSON.parse(await repo.read('packages/a/package.json')).version, '1.1.0');
    assert.equal(await runGit('rev-parse', 'HEAD'), head);
    assert.equal(await runGit('tag'), 'a@1.0.0\nb@1.0.0');
  });

  it('should leave the release to a later run if the remote has moved', async function () {
    const head = await runGit('rev-parse', 'HEAD');
    await repo.commit('chore: elsewhere');
    await runGit('push', '--quiet', 'origin', 'main');
    await runGit('reset', '--quiet', '--hard', head);
    assert.equal((await release()).outcome, 'superseded');
    await assertUntouched(head);
  });

  it('should undo the release if the remote moves before the push', async function () {
    // `postversion` runs between committing and pushing.
    const tree = 'HEAD^{tree}';
    await addScripts('a', {postversion: `git push --quiet origin $(git commit-tree -p HEAD~1 -m x "${tree}"):main`});
    const head = await runGit('rev-parse', 'HEAD');
    assert.equal((await release()).outcome, 'superseded');
    await assertUntouched(head);
  });

  it('should undo the release if the push is rejected', async function () {
    const hook = path.join(remote, 'hooks', 'pre-receive');
    await writeFile(hook, '#!/bin/sh\nexit 1\n');
    await chmod(hook, 0o755);
    const head = await runGit('rev-parse', 'HEAD');
    await assert.rejects(release(), /pre-receive hook declined/);
    await assertUntouched(head);
    assert.deepEqual(await readRemote('tag'), ['a@1.0.0', 'b@1.0.0']);
  });

  it('should report a release that arrived although the push failed', async function (t) {
    // A `git` that fails after pushing, as when the connection drops.
    const {stdout} = await execFileAsync('sh', ['-c', 'command -v git']);
    const bin = await mkdtemp(path.join(tmpdir(), 'releaser-bin-'));
    const searchPath = process.env.PATH;
    t.after(async () => {
      process.env.PATH = searchPath;
      await rm(bin, {recursive: true, force: true});
    });
    const marker = path.join(bin, 'pushed');
    const fail = `case " $* " in *" push "*) touch '${marker}'; exit 1;; esac`;
    const script = `#!/bin/sh\n'${stdout.trim()}' "$@"\ncode=$?\n${fail}\nexit $code\n`;
    await writeFile(path.join(bin, 'git'), script, {mode: 0o755});
    process.env.PATH = [bin, searchPath].join(path.delimiter);
    const {outcome, releases} = await release();
    await assert.doesNotReject(access(marker), 'the fake git did not fail a push');
    assert.equal(outcome, 'released');
    assert.equal(releases.length, 2);
    assert.deepEqual(await readRemote('rev-parse', 'main'), [await runGit('rev-parse', 'HEAD')]);
    assert.equal(await runGit('tag'), 'a@1.0.0\na@1.1.0\nb@1.0.0\nb@1.0.1');
  });

  it('should refuse to extend an untracked changelog', async function () {
    await release(true);
    await runGit('checkout', '--quiet', '--', '.');
    await assert.rejects(release(), /Untracked .*packages\/a\/CHANGELOG\.md/);
    await assert.rejects(release(true), /Untracked/);
  });

  it('should undo the release if a script fails', async function () {
    // `b` is versioned after `a`, whose files are written by then.
    await addScripts('b', {version: 'exit 1'});
    const head = await runGit('rev-parse', 'HEAD');
    await assert.rejects(release(), /exit 1 failed/);
    await assertUntouched(head);
    await assert.rejects(repo.read('packages/a/CHANGELOG.md'), {code: 'ENOENT'});
  });

  it('should refuse uncommitted changes', async function () {
    await repo.write('packages/a/index.js', '// wip\n');
    await assert.rejects(release(), /uncommitted changes/);
    await assert.rejects(release(true), /uncommitted changes/);
  });

  it('should refuse a branch that is not allowed, or a detached HEAD', async function () {
    await runGit('checkout', '--quiet', '-b', 'topic');
    await assert.rejects(release(), /topic is not in allowBranches: main/);
    await runGit('checkout', '--quiet', '--detach');
    await assert.rejects(release(), /detached/);
  });
});

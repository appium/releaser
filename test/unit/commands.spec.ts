import assert from 'node:assert/strict';
import {after, before, describe, it} from 'node:test';

import {openProject, planRelease} from '../../lib/commands/index.js';
import {parseConfig} from '../../lib/config/index.js';
import {renderMarkdown} from '../../lib/report/index.js';
import {TestRepo} from './helpers/repo.js';

// The adapters run against a real repository here.
describe('commands', function () {
  const config = parseConfig({
    schemaRev: 1,
    ignoreChanges: ['**/test/**', '*.md', 'packages/held/**'],
    changelogTypes: [{type: 'feat'}, {type: 'docs', effect: 'hidden'}],
  });
  let repo: TestRepo;

  before(async function () {
    repo = await TestRepo.create();
    await repo.addPackage('a', {});
    await repo.addPackage('b', {dependencies: {a: '^1.0.0'}});
    await repo.addPackage('quiet', {});
    await repo.commit('chore: init');
    await repo.tag('a@1.0.0', 'b@1.0.0', 'quiet@1.0.0');
    await repo.change('a', 'feat: add something');
    await repo.change('quiet', 'docs: explain', 'README.md');
    await repo.change('quiet', 'test: cover', 'test/a.spec.js');
    await repo.addPackage('held', {private: true});
    await repo.commit('feat: hold back');
  });

  after(async function () {
    await repo.remove();
  });

  it('should plan from the commits since each release tag', async function () {
    const {releases} = await planRelease({root: repo.root, config});
    assert.deepEqual(
      releases.map(({name, to, level, dependencies}) => [name, to, level, dependencies]),
      [
        ['a', '1.1.0', 'minor', []],
        ['b', '1.0.1', 'patch', ['a']],
      ],
    );
    assert.deepEqual(releases[0].commits, ['feat: add something']);
  });

  it('should release a package without tags once it is not ignored', async function () {
    const {releases} = await planRelease({root: repo.root, config: parseConfig({schemaRev: 1})});
    assert.ok(releases.some(({name}) => name === 'held'));
  });

  it('should plan an older ref without a checkout', async function () {
    const {releases} = await planRelease({root: repo.root, config, ref: 'a@1.0.0'});
    assert.deepEqual(releases, []);
    assert.match(renderMarkdown({releases, skipped: []}), /No packages would be released/);
  });

  it('should refuse a history that lost a release commit', async function (t) {
    const rewritten = await TestRepo.create();
    t.after(() => rewritten.remove());
    await rewritten.addPackage('a', {version: '1.0.1'});
    await rewritten.commit('chore: publish');
    await rewritten.tag('a@1.0.1');
    // Like a rebase: the same content in a new commit, leaving the tag behind.
    await rewritten.runGit('commit', '--amend', '-m', 'chore: publish again');
    await assert.rejects(planRelease({root: rewritten.root, config: parseConfig({schemaRev: 1})}), /a@1\.0\.1/);
  });

  it('should find the root and the default config from a subdirectory', async function () {
    const project = await openProject(`${repo.root}/packages/a`);
    assert.ok(project.root.endsWith(repo.root.split('/').at(-1) as string));
    assert.deepEqual(project.config.ignoreChanges, []);
  });
});

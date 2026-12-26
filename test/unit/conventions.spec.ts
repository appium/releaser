import assert from 'node:assert/strict';
import {after, before, describe, it} from 'node:test';

import {recommendBump, renderChangelogEntry} from '../../lib/conventions/index.js';
import {TestRepo} from './helpers/repo.js';

describe('conventions', function () {
  let repo: TestRepo;
  const buildRange = () => ({root: repo.root, dir: 'packages/a', to: 'HEAD'});

  before(async function () {
    repo = await TestRepo.create();
    await repo.addPackage('a', {});
    await repo.commit('chore: init');
    await repo.tag('a@1.0.0');
    await repo.change('a', 'refactor!: drop the old API');
    await repo.tag('a@2.0.0');
    await repo.change('a', 'feat: add something', 'test/a.spec.js');
    await repo.change('a', 'docs: explain', 'README.md');
    await repo.change('other', 'feat!: elsewhere');
  });

  after(async function () {
    await repo.remove();
  });

  it('should recommend from the commits touching the directory', async function () {
    const {level, commits} = await recommendBump({...buildRange(), from: 'a@2.0.0'});
    assert.equal(level, 'minor');
    assert.deepEqual(commits, ['docs: explain', 'feat: add something']);
  });

  it('should treat a breaking change as major', async function () {
    assert.equal((await recommendBump(buildRange())).level, 'major');
  });

  it('should recommend a patch without releasable commits', async function () {
    assert.equal((await recommendBump({...buildRange(), from: 'a@2.0.0', to: 'a@2.0.0'})).level, 'patch');
  });

  it('should read signed commits when git is set to show signatures', async function (t) {
    const signed = await TestRepo.create();
    t.after(() => signed.remove());
    await signed.enableSignatures();
    await signed.change('a', 'feat!: drop the old API');
    const {level, commits} = await recommendBump({root: signed.root, dir: 'packages/a', to: 'HEAD'});
    assert.equal(level, 'major');
    assert.deepEqual(commits, ['feat!: drop the old API']);
  });

  it('should not count types that are configured as hidden', async function () {
    const types = [{type: 'feat', effect: 'hidden' as const}];
    assert.equal((await recommendBump({...buildRange(), from: 'a@2.0.0'}, types)).level, 'patch');
  });

  it('should render the commits of a package since its previous release', async function () {
    const request = {root: repo.root, dir: 'packages/a', tagPrefix: 'a@', tag: 'a@2.1.0', previousTag: 'a@2.0.0'};
    const entry = await renderChangelogEntry(request);
    assert.match(entry, /a@2\.0\.0\.\.\.a@2\.1\.0/);
    assert.match(entry, /\* add something/);
    assert.doesNotMatch(entry, /drop the old API|elsewhere/);
  });

  it('should link issue numbers only', async function (t) {
    const other = await TestRepo.create();
    t.after(() => other.remove());
    const repository = 'https://github.com/appium/x.git';
    await other.addPackage('a', {repository});
    await other.commit('chore: init');
    await other.change('a', 'feat: add thing (#12)\n\nBREAKING CHANGE: Driver#isProxy() is gone');
    const entry = await renderChangelogEntry({root: other.root, dir: 'packages/a', tagPrefix: 'a@', tag: 'a@2.0.0'});
    assert.match(entry, /\[#12\]\(https:\/\/github\.com\/appium\/x\/issues\/12\)/);
    assert.match(entry, /Driver#isProxy\(\) is gone/);
  });
});

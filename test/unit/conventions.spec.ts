import assert from 'node:assert/strict';
import {after, before, describe, it} from 'node:test';

import {recommendBump} from '../../lib/conventions/index.js';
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

  it('should not count types that are configured as hidden', async function () {
    const types = [{type: 'feat', effect: 'hidden' as const}];
    assert.equal((await recommendBump({...buildRange(), from: 'a@2.0.0'}, types)).level, 'patch');
  });
});

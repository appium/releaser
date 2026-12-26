import assert from 'node:assert/strict';
import {describe, it} from 'node:test';

import {GitRepository} from '../../lib/git/index.js';
import {TestRepo} from './helpers/repo.js';

describe('git', function () {
  it('should list one tag per line whatever the column settings are', async function (t) {
    const repo = await TestRepo.create();
    t.after(() => repo.remove());
    await repo.commit('chore: init');
    await repo.tag('a@1.0.0', 'b@1.0.0');
    await repo.runGit('config', 'column.ui', 'always');
    const repository = new GitRepository(repo.root);
    assert.deepEqual(await repository.listTags(), ['a@1.0.0', 'b@1.0.0']);
    assert.deepEqual(await repository.listMergedTags('HEAD'), ['a@1.0.0', 'b@1.0.0']);
  });

  it('should not list merge commits', async function (t) {
    const repo = await TestRepo.create();
    t.after(() => repo.remove());
    await repo.addPackage('a', {});
    await repo.commit('chore: init');
    await repo.tag('a@1.0.0');
    await repo.runGit('checkout', '-b', 'side');
    await repo.change('a', 'chore(deps-dev): x', 'x.js');
    await repo.runGit('checkout', 'main');
    await repo.change('a', 'chore(deps-dev): y', 'y.js');
    await repo.runGit('merge', '--no-ff', 'side');
    const query = {dir: 'packages/a', ignore: [], from: 'a@1.0.0', to: 'HEAD'};
    const subjects = await new GitRepository(repo.root).listCommitSubjects(query);
    assert.deepEqual(subjects.toSorted(), ['chore(deps-dev): x', 'chore(deps-dev): y']);
  });
});

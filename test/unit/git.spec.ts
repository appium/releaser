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

  it('should list a merge only if it has changes of its own', async function (t) {
    const repo = await TestRepo.create();
    t.after(() => repo.remove());
    await repo.addPackage('a', {});
    await repo.commit('chore: init');
    await repo.tag('a@1.0.0');
    const repository = new GitRepository(repo.root);
    const listSubjects = async () => {
      const query = {dir: 'packages/a', ignore: [], from: 'a@1.0.0', to: 'HEAD'};
      return (await repository.listCommitSubjects(query)).toSorted();
    };
    await repo.runGit('checkout', '-b', 'clean');
    await repo.change('a', 'chore: x', 'x.js');
    await repo.runGit('checkout', 'main');
    await repo.change('a', 'chore: y', 'y.js');
    await repo.runGit('merge', '--no-ff', 'clean');
    assert.deepEqual(await listSubjects(), ['chore: x', 'chore: y']);

    await repo.runGit('checkout', '-b', 'conflicting');
    await repo.change('a', 'chore: theirs', 'z.js');
    await repo.runGit('checkout', 'main');
    await repo.change('a', 'chore: ours', 'z.js');
    await assert.rejects(repo.runGit('merge', 'conflicting'));
    await repo.write('packages/a/z.js', '// resolved\n');
    await repo.commit('fix: resolve conflict');
    const expected = ['chore: ours', 'chore: theirs', 'chore: x', 'chore: y', 'fix: resolve conflict'];
    assert.deepEqual(await listSubjects(), expected);
  });
});

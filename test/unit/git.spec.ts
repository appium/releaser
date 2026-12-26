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
});

import assert from 'node:assert/strict';
import {describe, it} from 'node:test';

import {findUnpublished, type PublishAttempt, publishQueue, type PublishRegistry} from '../../lib/publishing/index.js';
import type {Workspace} from '../../lib/workspaces/index.js';

describe('publishing', function () {
  const workspace = (name: string, ...dependencies: string[]): Workspace => ({
    name,
    dir: `packages/${name}`,
    version: '1.0.0',
    private: false,
    dependencies: new Map(dependencies.map((dependency) => [dependency, '^1.0.0'])),
  });
  // `a` depends on `b`, which depends on `c`.
  const workspaces = [workspace('a', 'b'), workspace('b', 'c'), workspace('c'), workspace('d')];
  const tags = workspaces.map(({name}) => `${name}@1.0.0`);
  const history = {hasChangedSince: async () => false};

  function createRegistry(publish: (dir: string) => Promise<PublishAttempt>): PublishRegistry {
    return {listVersions: async () => [], publish, waitForVersion: async () => {}};
  }

  it('should queue the missing public packages, dependencies first', async function () {
    const registry = {
      ...createRegistry(async () => 'published'),
      listVersions: async (name: string) => (name === 'd' ? ['1.0.0'] : ['0.9.0']),
    };
    const input = {workspaces: [...workspaces, {...workspace('p'), private: true}], tags, history, registry};
    const {ready} = await findUnpublished(input);
    assert.deepEqual(
      ready.map(({spec}) => spec),
      ['c@1.0.0', 'b@1.0.0', 'a@1.0.0'],
    );
  });

  it('should leave out all dependents of what fails', async function () {
    const registry = createRegistry(async (dir) => {
      if (dir === 'packages/c') {
        throw new Error('refused');
      }
      return 'published';
    });
    const queue = await findUnpublished({workspaces, tags, history, registry});
    const {published, failed} = await publishQueue({queue, workspaces, registry});
    assert.deepEqual(published, ['d@1.0.0']);
    assert.deepEqual(
      failed.map(({name}) => name),
      ['c', 'b', 'a'],
    );
  });

  it('should give up on a conflict that stays', async function () {
    let attempts = 0;
    const registry = createRegistry(async () => {
      attempts++;
      return 'conflict';
    });
    const queue = await findUnpublished({workspaces: [workspace('c')], tags, history, registry});
    const {failed} = await publishQueue({queue, workspaces, registry});
    assert.match(failed[0].reason, /rejected the provenance 3 times/);
    assert.equal(attempts, 3);
  });
});

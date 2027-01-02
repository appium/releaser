import assert from 'node:assert/strict';
import {describe, it} from 'node:test';

import {
  blockPrereleases,
  findUnpublished,
  type PublishAttempt,
  publishQueue,
  type PublishRegistry,
} from '../../lib/publishing/index.js';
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

  it('should order and block public packages linked transitively through a private workspace', async function () {
    const all = [workspace('a', 'p'), {...workspace('p', 'z'), private: true}, workspace('z')];
    const allTags = ['a@1.0.0', 'z@1.0.0'];
    const registry = createRegistry(async (dir) => {
      if (dir === 'packages/z') {
        throw new Error('refused');
      }
      return 'published';
    });
    const queue = await findUnpublished({workspaces: all, tags: allTags, history, registry});
    assert.deepEqual(
      queue.ready.map(({spec}) => spec),
      ['z@1.0.0', 'a@1.0.0'],
    );
    const {published, failed} = await publishQueue({queue, workspaces: all, registry});
    assert.deepEqual(published, []);
    assert.deepEqual(
      failed.map(({name}) => name),
      ['z', 'a'],
    );
    assert.equal(failed[1].reason, 'a dependency was not published');
  });

  it('should prioritize direct public dependencies over cycles through a private workspace', async function () {
    // Public `base` devDepends on private `utils`, `utils` depends on public `driver`,
    // and public `driver` directly depends on `base`.
    const all = [
      workspace('base', 'utils'),
      workspace('driver', 'base'),
      {...workspace('utils', 'driver'), private: true},
    ];
    const allTags = ['base@1.0.0', 'driver@1.0.0'];
    const registry = createRegistry(async (dir) => {
      if (dir === 'packages/base') {
        throw new Error('refused');
      }
      return 'published';
    });
    const queue = await findUnpublished({workspaces: all, tags: allTags, history, registry});
    assert.deepEqual(
      queue.ready.map(({spec}) => spec),
      ['base@1.0.0', 'driver@1.0.0'],
    );
    const {published, failed} = await publishQueue({queue, workspaces: all, registry});
    assert.deepEqual(published, []);
    assert.deepEqual(
      failed.map(({name}) => name),
      ['base', 'driver'],
    );
    assert.equal(failed[1].reason, 'a dependency was not published');
  });

  it('should block the dependents of what it blocks', async function () {
    const registry = createRegistry(async () => 'published');
    const changed = {hasChangedSince: async (dir: string) => dir === 'packages/c'};
    const {ready, blocked} = await findUnpublished({workspaces, tags, history: changed, registry});
    assert.deepEqual(
      ready.map(({name}) => name),
      ['d'],
    );
    assert.deepEqual(
      blocked.map(({name}) => name),
      ['c', 'b', 'a'],
    );
  });

  it('should give a dist-tag to the prereleases only, if there are any', async function () {
    const tagged: (string | undefined)[] = [];
    const registry: PublishRegistry = {
      ...createRegistry(async () => 'published'),
      publish: async (dir, distTag) => {
        tagged.push(distTag);
        return 'published';
      },
    };
    const prerelease = {...workspace('e'), version: '1.0.0-beta.0'};
    const publish = async (all: Workspace[]) => {
      const existing = all.map(({name, version}) => `${name}@${version}`);
      const queue = await findUnpublished({workspaces: all, tags: existing, history, registry});
      await publishQueue({queue: blockPrereleases(queue, all, 'beta'), workspaces: all, registry, distTag: 'beta'});
      return tagged.splice(0);
    };
    assert.deepEqual(await publish([workspace('d'), prerelease]), [undefined, 'beta']);
    assert.deepEqual(await publish([workspace('d')]), ['beta']);
  });

  it('should publish the independent packages while npm is still processing one', async function () {
    const events: string[] = [];
    const {promise, resolve} = Promise.withResolvers<void>();
    const registry: PublishRegistry = {
      listVersions: async () => [],
      publish: async (dir) => {
        events.push(dir.slice('packages/'.length));
        // `d` is last, so `c` is served once everything independent of it was tried.
        if (dir === 'packages/d') {
          resolve();
        }
        return dir === 'packages/c' ? 'exists' : 'published';
      },
      waitForVersion: async () => {
        await promise;
        events.push('c served');
      },
    };
    const all = [workspace('c'), workspace('b', 'c'), workspace('d')];
    const queue = await findUnpublished({workspaces: all, tags, history, registry});
    // `d` before `b`, so that something independent follows the accepted `c`.
    queue.ready.sort((one, two) => 'cdb'.indexOf(one.name) - 'cdb'.indexOf(two.name));
    await publishQueue({queue, workspaces: all, registry});
    assert.deepEqual(events, ['c', 'd', 'c served', 'b']);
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

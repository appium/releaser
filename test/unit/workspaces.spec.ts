import assert from 'node:assert/strict';
import {describe, it} from 'node:test';

import {collectWithDependents, type FileSource, mapDependents, readWorkspaces} from '../../lib/workspaces/index.js';

function createSource(files: Record<string, unknown>): FileSource {
  return {
    listFiles: async () => Object.keys(files),
    readFile: async (file) => JSON.stringify(files[file]),
  };
}

const ROOT = {workspaces: ['packages/*']};

describe('workspaces', function () {
  it('should read the declared workspaces only', async function () {
    const workspaces = await readWorkspaces(
      createSource({
        'package.json': ROOT,
        'packages/b/package.json': {name: 'b', version: '1.0.0', private: true},
        'packages/a/package.json': {name: 'a', version: '2.0.0'},
        'packages/a/test/fixture/package.json': {name: 'fixture'},
        'packages/unversioned/package.json': {name: 'unversioned', private: true},
      }),
    );
    assert.deepEqual(
      workspaces.map(({name, dir, private: isPrivate}) => [name, dir, isPrivate]),
      [
        ['a', 'packages/a', false],
        ['b', 'packages/b', true],
      ],
    );
  });

  it('should read the root package alone without workspaces', async function () {
    for (const workspaces of [undefined, [], {packages: []}]) {
      const root = {name: '@scope/solo', version: '1.2.3', workspaces, dependencies: {semver: '^7.0.0'}};
      const [solo, ...others] = await readWorkspaces(createSource({'package.json': root}));
      assert.deepEqual([solo.name, solo.dir, solo.version, solo.private], ['@scope/solo', '.', '1.2.3', false]);
      assert.equal(others.length, 0);
    }
  });

  it('should require a public root package without workspaces', async function () {
    for (const root of [{name: 'solo'}, {version: '1.0.0'}, {name: 'solo', version: '1.0.0', private: true}]) {
      await assert.rejects(readWorkspaces(createSource({'package.json': root})), /declares no "workspaces"/);
    }
  });

  it('should require a version of a public package', async function () {
    const source = createSource({'package.json': ROOT, 'packages/a/package.json': {name: 'a'}});
    await assert.rejects(readWorkspaces(source), /needs a "name" and a "version"/);
  });

  it('should reject a name that npm would not accept', async function () {
    for (const name of ['a|b', 'a`b', 'a\nb', '-a', '_a', '@scope/.a', '@scope/a b']) {
      const source = createSource({'package.json': ROOT, 'packages/a/package.json': {name, version: '1.0.0'}});
      await assert.rejects(readWorkspaces(source), /invalid "name"/);
    }
  });

  it('should accept the names npm accepts', async function () {
    for (const name of ['a', 'Legacy', '@scope/_a', '@scope/-a', '@_scope/a']) {
      const source = createSource({'package.json': ROOT, 'packages/a/package.json': {name, version: '1.0.0'}});
      assert.equal((await readWorkspaces(source))[0].name, name);
    }
  });

  it('should follow a `*` range to a local prerelease', async function () {
    const workspaces = await readWorkspaces(
      createSource({
        'package.json': ROOT,
        'packages/a/package.json': {name: 'a', version: '2.0.0-beta.0'},
        'packages/b/package.json': {name: 'b', version: '1.0.0', dependencies: {a: '*'}},
      }),
    );
    assert.deepEqual([...collectWithDependents(['a'], mapDependents(workspaces))], ['a', 'b']);
  });

  it('should collect transitive dependents with a matching range', async function () {
    const workspaces = await readWorkspaces(
      createSource({
        'package.json': ROOT,
        'packages/a/package.json': {name: 'a', version: '2.0.0'},
        'packages/b/package.json': {name: 'b', version: '1.0.0', dependencies: {a: '^2.0.0'}},
        'packages/c/package.json': {name: 'c', version: '1.0.0', devDependencies: {b: '^1.0.0'}},
        'packages/old/package.json': {name: 'old', version: '1.0.0', dependencies: {a: '^1.0.0'}},
      }),
    );
    const released = collectWithDependents(['a'], mapDependents(workspaces));
    assert.deepEqual([...released], ['a', 'b', 'c']);
  });

  it('should follow a peer dependency only if it uses the workspace protocol', async function () {
    const workspaces = await readWorkspaces(
      createSource({
        'package.json': ROOT,
        'packages/a/package.json': {name: 'a', version: '2.0.0'},
        'packages/linked/package.json': {name: 'linked', version: '1.0.0', peerDependencies: {a: 'workspace:^'}},
        'packages/plain/package.json': {name: 'plain', version: '1.0.0', peerDependencies: {a: '^2.0.0'}},
      }),
    );
    assert.deepEqual([...collectWithDependents(['a'], mapDependents(workspaces))], ['a', 'linked']);
  });
});

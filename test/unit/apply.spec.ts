import assert from 'node:assert/strict';
import {describe, it} from 'node:test';

import {applyReleases, runPostversionScripts} from '../../lib/apply/index.js';
import type {PlannedRelease} from '../../lib/planning/index.js';

function createRelease(name: string, dependencies: string[] = []): PlannedRelease {
  return {
    name,
    dir: name,
    private: false,
    from: '1.0.0',
    to: '1.1.0',
    tag: `${name}@1.1.0`,
    level: 'minor',
    changed: true,
    dependencies,
    commits: [],
  };
}

async function apply(releases: PlannedRelease[], initial: Record<string, string>, entry = '* a change\n') {
  const files = new Map(Object.entries(initial));
  const scripts: string[] = [];
  const written = await applyReleases({
    releases,
    files: {
      readFile: async (file) => files.get(file),
      writeFile: async (file, content) => void files.set(file, content),
    },
    scripts: {runScript: async (dir, name) => void scripts.push(`${dir} ${name}`)},
    renderEntry: async ({name, to}) => `## ${name} ${to}\n\n${entry}`,
  });
  return {files, scripts, written};
}

describe('apply', function () {
  const formatManifest = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

  it('should write dependencies before their dependents and run scripts around them', async function () {
    const {scripts, written} = await apply([createRelease('a', ['b']), createRelease('b')], {
      'a/package.json': formatManifest({dependencies: {b: '^1.0.0'}}),
      'b/package.json': formatManifest({}),
    });
    assert.deepEqual(scripts, ['. preversion', 'b preversion', 'b version', 'a preversion', 'a version', '. version']);
    assert.deepEqual(written, ['b/package.json', 'b/CHANGELOG.md', 'a/package.json', 'a/CHANGELOG.md']);
  });

  it('should run postversion scripts in the same order', async function () {
    const scripts: string[] = [];
    const releases = [createRelease('a', ['b']), createRelease('b')];
    await runPostversionScripts(releases, {runScript: async (dir, name) => void scripts.push(`${dir} ${name}`)});
    assert.deepEqual(scripts, ['b postversion', 'a postversion', '. postversion']);
  });

  it('should run the scripts of a released root package once', async function () {
    const release = {...createRelease('solo'), dir: '.'};
    const {scripts, written} = await apply([release], {'package.json': formatManifest({})});
    await runPostversionScripts([release], {runScript: async (dir, name) => void scripts.push(`${dir} ${name}`)});
    assert.deepEqual(scripts, ['. preversion', '. version', '. postversion']);
    assert.deepEqual(written, ['package.json', 'CHANGELOG.md']);
  });

  it('should rewrite only the first collection holding a released dependency', async function () {
    const before = {
      name: 'a',
      version: '1.0.0',
      peerDependencies: {b: '^1.0.0'},
      devDependencies: {b: '~1.0.0', z: '1.0.0', c: 'workspace:~'},
      dependencies: {d: 'file:../d'},
    };
    const releases = [createRelease('a', ['b', 'c', 'd']), createRelease('b'), createRelease('c'), createRelease('d')];
    const initial = Object.fromEntries(releases.map(({dir}) => [`${dir}/package.json`, formatManifest({})]));
    const {files} = await apply(releases, {...initial, 'a/package.json': JSON.stringify(before, null, 4)});
    const written = files.get('a/package.json') as string;
    assert.ok(written.startsWith('{\n    "name"') && written.endsWith('}\n'));
    assert.equal(
      formatManifest(JSON.parse(written)),
      formatManifest({
        ...before,
        version: '1.1.0',
        devDependencies: {b: '^1.1.0', c: 'workspace:~', z: '1.0.0'},
      }),
    );
  });

  it('should put the new entry under the header of the changelog', async function () {
    const header =
      '# Change Log\n\nAll notable changes to this project will be documented in this file.\n' +
      'See [Conventional Commits](https://conventionalcommits.org) for commit guidelines.';
    const {files} = await apply([createRelease('a')], {
      'a/package.json': formatManifest({}),
      'a/CHANGELOG.md': `${header}\n\n## a 1.0.0\n\n* older\n`,
    });
    assert.equal(files.get('a/CHANGELOG.md'), `${header}\n\n## a 1.1.0\n\n* a change\n\n\n## a 1.0.0\n\n* older\n`);
  });

  it('should note a release without listed commits', async function () {
    const {files} = await apply([createRelease('a')], {'a/package.json': formatManifest({})}, '');
    assert.match(
      files.get('a/CHANGELOG.md') as string,
      /\n## a 1\.1\.0\n\n\*\*Note:\*\* Version bump only for package a\n$/,
    );
  });
});

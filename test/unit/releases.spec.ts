import assert from 'node:assert/strict';
import {describe, it} from 'node:test';

import {
  createMissingReleases,
  findMissingAssets,
  type UploadInput,
  uploadMissingAssets,
} from '../../lib/releases/index.js';

describe('releases', function () {
  const workspace = (name: string, version: string) => ({
    name,
    dir: `packages/${name}`,
    version,
    private: false,
    dependencies: new Map<string, string>(),
  });

  /** Releases of `a@version` with the given changelog. */
  async function release(version: string, changelog: string) {
    const created: {tag: string; notes: string; prerelease: boolean}[] = [];
    await createMissingReleases({
      workspaces: [workspace('a', version), workspace('untagged', '1.0.0')],
      tags: [`a@${version}`],
      host: {hasRelease: async () => false, createRelease: async (one) => void created.push(one)},
      changelogs: {readChangelog: async () => changelog},
    });
    assert.equal(created.length, 1);
    return created[0];
  }

  it('should take the section of the version as the notes', async function () {
    const changelog = [
      '# Change Log',
      '## [1.1.0](https://x/compare/a@1.0.1...a@1.1.0) (2026-01-02)',
      '',
      '### Features',
      '',
      '* more',
      '',
      '## <small>1.0.1 (2026-01-01)</small>',
      '',
      '* less',
      '# 1.0.0 (2025-01-01)',
    ].join('\n');
    const {notes} = await release('1.1.0', changelog);
    assert.equal(notes, '## [1.1.0](https://x/compare/a@1.0.1...a@1.1.0) (2026-01-02)\n\n### Features\n\n* more\n');
    assert.equal((await release('1.0.1', changelog)).notes, '## <small>1.0.1 (2026-01-01)</small>\n\n* less\n');
    assert.equal((await release('1.0.0', changelog)).notes, '# 1.0.0 (2025-01-01)\n');
    assert.equal((await release('2.0.0', changelog)).notes, '');
  });

  /** Uploads for `a@1.0.0`, whose release has the given assets and whose build made `local`. */
  async function upload(local: Record<string, string[]>, present: string[] = [], input: Partial<UploadInput> = {}) {
    const uploaded: string[] = [];
    const report = await uploadMissingAssets({
      workspaces: [workspace('a', '1.0.0')],
      tags: ['a@1.0.0'],
      assets: {a: Object.keys(local)},
      host: {
        findAssets: async () => present.map((name) => ({name, complete: true})),
        checkAsset: () => {},
        uploadAsset: async (_tag, file) => void uploaded.push(file),
      },
      files: {findFiles: async (pattern) => local[pattern] ?? []},
      history: {hasChangedSince: async () => false},
      ...input,
    });
    return {uploaded, reasons: report.failed.map(({reason}) => reason)};
  }

  it('should upload the other matches of a pattern that some asset satisfies', async function () {
    const {uploaded, reasons} = await upload({'out/*.zip': ['out/1.zip', 'out/2.zip']}, ['1.zip']);
    assert.deepEqual([uploaded, reasons], [['out/2.zip'], []]);
  });

  it('should report a pattern that neither a file nor an asset matches', async function () {
    const {uploaded, reasons} = await upload({'out/a.apk': ['out/a.apk'], 'out/b.apk': [], 'out/c.apk': []}, ['c.apk']);
    assert.deepEqual(uploaded, ['out/a.apk']);
    assert.deepEqual(reasons, ['no file matches out/b.apk']);
  });

  it('should not pick between files of the same name', async function () {
    const {uploaded, reasons} = await upload({'*/a.apk': ['debug/a.apk', 'release/a.apk']});
    assert.deepEqual(uploaded, []);
    assert.match(reasons[0], /same name: debug\/a\.apk, release\/a\.apk/);
  });

  it('should fail without the tag or the release', async function () {
    const local = {'out/a.apk': ['out/a.apk']};
    assert.match((await upload(local, [], {tags: []})).reasons[0], /no such tag/);
    const host = {findAssets: async () => undefined, checkAsset: () => {}, uploadAsset: async () => {}};
    assert.match((await upload(local, [], {host})).reasons[0], /no GitHub release/);
  });

  it('should reject assets of an unknown or undeclared package', async function () {
    await assert.rejects(upload({}, [], {assets: {b: ['x']}}), /there is no package b/);
    await assert.rejects(upload({}, [], {packageName: 'a', assets: {}}), /No assets are declared for "a"/);
    // Not the same as no `--package`.
    await assert.rejects(upload({}, [], {packageName: ''}), /No assets are declared for ""/);
  });

  it('should not mind other packages of the config when uploading for one', async function () {
    const assets = {a: ['out/a.apk'], added: ['x']};
    const files = {findFiles: async () => ['out/a.apk']};
    const {uploaded, reasons} = await upload({}, [], {assets, files, packageName: 'a'});
    assert.deepEqual([uploaded, reasons], [['out/a.apk'], []]);
  });

  it('should list what releases lack, those of untagged versions aside', async function () {
    const missing = await findMissingAssets({
      workspaces: [workspace('a', '1.2.0'), workspace('b', '1.0.0'), workspace('untagged', '1.0.0')],
      tags: ['a@1.2.0', 'b@1.0.0'],
      assets: {a: ['out/a-v{version}.apk', 'out/*.txt'], b: ['b.zip'], untagged: ['c.zip']},
      host: {
        // `b` has no release at all yet.
        findAssets: async (tag) => (tag === 'a@1.2.0' ? [{name: 'notes.txt', complete: true}] : undefined),
        checkAsset: () => {},
        uploadAsset: async () => {},
      },
    });
    assert.deepEqual(missing, [
      {name: 'a', tag: 'a@1.2.0', patterns: ['out/a-v1.2.0.apk']},
      {name: 'b', tag: 'b@1.0.0', patterns: ['b.zip']},
    ]);
  });

  it('should mark prereleases', async function () {
    const {prerelease} = await release('2.0.0-beta.0', '## [2.0.0-beta.0](url) (date)\n');
    assert.equal(prerelease, true);
  });
});

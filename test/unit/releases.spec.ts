import assert from 'node:assert/strict';
import {describe, it} from 'node:test';

import {createMissingReleases} from '../../lib/releases/index.js';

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

  it('should mark prereleases', async function () {
    const {prerelease} = await release('2.0.0-beta.0', '## [2.0.0-beta.0](url) (date)\n');
    assert.equal(prerelease, true);
  });
});

import assert from 'node:assert/strict';
import {tmpdir} from 'node:os';
import {afterEach, beforeEach, describe, it} from 'node:test';

import {GitHubReleases} from '../../lib/github/index.js';
import {FakeGh} from './helpers/gh.js';

describe('github', function () {
  let gh: FakeGh;

  beforeEach(async function () {
    gh = await FakeGh.install();
  });

  afterEach(async function () {
    await gh.remove();
  });

  it('should accept only files that keep their name', function () {
    const releases = new GitHubReleases(tmpdir(), 'appium/none');
    releases.checkAsset('out dir/@appium-x_1.0.0+2.apk');
    for (const file of ['My App.apk', 'app(1).apk', '.env', 'app..apk', 'app.apk.']) {
      assert.throws(() => releases.checkAsset(`out/${file}`), /GitHub would rename it/, file);
    }
    for (const file of ['a#1/app.apk', '[x]/app.apk']) {
      assert.throws(() => releases.checkAsset(file), /cannot take a path/, file);
    }
  });

  it('should keep a token in the remote URL out of its errors', async function () {
    const releases = new GitHubReleases(tmpdir(), 'https://x-access-token:secret@github.com/appium/none.git');
    // The fake fails to verify the tag in such a repository.
    await assert.rejects(releases.createRelease({tag: 'a@1.0.0', notes: '', prerelease: false}), (err: Error) => {
      assert.match(err.message, /--repo https:\/\/github\.com\/appium\/none\.git/);
      assert.doesNotMatch(JSON.stringify(err, Object.getOwnPropertyNames(err)), /secret/);
      return true;
    });
  });
});

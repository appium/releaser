import assert from 'node:assert/strict';
import {describe, it} from 'node:test';

import {
  assertTagFormat,
  findLastTag,
  formatReleaseMessage,
  formatTag,
  incrementVersion,
  parseReleaseMessage,
} from '../../lib/versions/index.js';

describe('versions', function () {
  it('should increment a stable version', function () {
    assert.equal(incrementVersion('1.2.3', 'major'), '2.0.0');
    assert.equal(incrementVersion('1.2.3', 'minor'), '1.3.0');
    assert.equal(incrementVersion('1.2.3', 'patch'), '1.2.4');
  });

  it('should bump minor on a breaking change of a 0.x version', function () {
    assert.equal(incrementVersion('0.2.3', 'major'), '0.3.0');
  });

  it('should start a prerelease at the level', function () {
    assert.equal(incrementVersion('1.2.3', 'major', 'beta'), '2.0.0-beta.0');
    assert.equal(incrementVersion('1.2.3', 'patch', 'beta'), '1.2.4-beta.0');
  });

  it('should continue a prerelease that already covers the level', function () {
    assert.equal(incrementVersion('2.0.0-beta.1', 'major', 'beta'), '2.0.0-beta.2');
    assert.equal(incrementVersion('1.3.0-beta.1', 'patch', 'beta'), '1.3.0-beta.2');
  });

  it('should raise a prerelease below the level', function () {
    assert.equal(incrementVersion('1.3.0-beta.1', 'major', 'beta'), '2.0.0-beta.0');
    assert.equal(incrementVersion('1.2.4-beta.1', 'minor', 'beta'), '1.3.0-beta.0');
  });

  it('should graduate a prerelease', function () {
    assert.equal(incrementVersion('2.0.0-beta.3', 'patch'), '2.0.0');
  });

  it('should find the highest release tag of a package', function () {
    const tags = ['a@1.9.0', 'a@1.10.0', 'a@nonsense', 'a-b@3.0.0', '@scope/a@4.0.0'];
    assert.equal(findLastTag('a', tags), 'a@1.10.0');
    assert.equal(findLastTag('@scope/a', tags), '@scope/a@4.0.0');
    assert.equal(findLastTag('c', tags), undefined);
  });

  it('should name tags as the format says', function () {
    assert.equal(formatTag('a', '1.0.0', 'v{version}'), 'v1.0.0');
    assert.equal(formatTag('a', '1.0.0', '{name}-v{version}'), 'a-v1.0.0');
    const tags = ['v1.9.0', 'v1.10.0', 'a@3.0.0', 'vnext'];
    assert.equal(findLastTag('a', tags, 'v{version}'), 'v1.10.0');
  });

  it('should refuse a format without the name for several packages', function () {
    assertTagFormat(1, 'v{version}');
    assertTagFormat(2);
    assert.throws(() => assertTagFormat(2, 'v{version}'), /needs "\{name\}"/);
  });

  it('should write a release commit message that it can read back', function () {
    const message = formatReleaseMessage(['@scope/a@1.0.1', 'b@2.0.0-beta.0']);
    assert.equal(message, 'chore: publish\n\n - @scope/a@1.0.1\n - b@2.0.0-beta.0');
    assert.deepEqual([...parseReleaseMessage(message).keys()], ['@scope/a', 'b']);
  });

  it('should read the releases from a release commit message', function () {
    const message = 'chore: publish\n\n - @scope/a@1.0.1\n - b@2.0.0-beta.0\n';
    assert.deepEqual(
      [...parseReleaseMessage(message)],
      [
        ['@scope/a', '1.0.1'],
        ['b', '2.0.0-beta.0'],
      ],
    );
  });
});

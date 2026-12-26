import assert from 'node:assert/strict';
import {describe, it} from 'node:test';

import {parseConfig} from '../../lib/config/index.js';

describe('config', function () {
  it('should default to no rules', function () {
    const rules = {ignoreChanges: [], skipIfOnlyCommits: [], allowBranches: []};
    assert.deepEqual(parseConfig({}), {...rules, changelogTypes: undefined});
  });

  it('should reject unknown keys', function () {
    assert.throws(() => parseConfig({ignoreChange: []}), /unknown keys: ignoreChange/);
  });

  it('should reject globs that git pathspecs cannot express', function () {
    assert.throws(() => parseConfig({ignoreChanges: ['!a']}), /negation, braces or extglobs/);
    assert.throws(() => parseConfig({ignoreChanges: ['*.{md,txt}']}), /negation, braces or extglobs/);
    assert.throws(() => parseConfig({ignoreChanges: ['**/*.+(txt|md)']}), /negation, braces or extglobs/);
  });

  it('should reject changelog type settings that the preset ignores', function () {
    const changelogTypes = [{type: 'chore', hidden: true}];
    assert.throws(() => parseConfig({changelogTypes}), /unknown keys in the "chore" changelog type: hidden/);
  });
});

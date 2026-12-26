import assert from 'node:assert/strict';
import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {afterEach, beforeEach, describe, it} from 'node:test';

import {CONFIG_FILE, CURRENT_SCHEMA_REV, loadConfig, migrateConfigFile, parseConfig} from '../../lib/config/index.js';

const DEFAULTS = {ignoreChanges: [], skipIfOnlyCommits: [], allowBranches: [], changelogTypes: undefined};
const SCHEMA_FILE = new URL('../../../schema/releaser.config.schema.json', import.meta.url);

describe('config', function () {
  it('should default to no rules', function () {
    assert.deepEqual(parseConfig({}), DEFAULTS);
  });

  it('should accept every setting of the schema', function () {
    const config = {
      ignoreChanges: ['**/*.md'],
      skipIfOnlyCommits: ['chore(deps-dev)'],
      allowBranches: ['main'],
      changelogTypes: [{type: 'chore', scope: 'deps-dev', section: 'Chores', effect: 'hidden'}],
    };
    assert.deepEqual(parseConfig({$schema: 'x', schemaRev: CURRENT_SCHEMA_REV, ...config}), config);
  });

  it('should reject unknown keys', function () {
    assert.throws(() => parseConfig({ignoreChange: []}), /ignoreChange: unknown key/);
  });

  it('should name the value that has the wrong shape', function () {
    assert.throws(() => parseConfig([]), /must be an object/);
    assert.throws(() => parseConfig({allowBranches: 'main'}), /allowBranches: .*Expected "array"/);
    assert.throws(() => parseConfig({skipIfOnlyCommits: ['']}), /skipIfOnlyCommits\/0: /);
    assert.throws(() => parseConfig({changelogTypes: [{}]}), /changelogTypes\/0: .*"type"/);
    const changelogTypes = [{type: 'fix', effect: 'none'}];
    assert.throws(() => parseConfig({changelogTypes}), /changelogTypes\/0\/effect: /);
  });

  it('should reject globs that git pathspecs cannot express', function () {
    for (const glob of ['!a', '*.{md,txt}', '**/*.+(txt|md)']) {
      const parse = () => parseConfig({ignoreChanges: [glob]});
      assert.throws(parse, /ignoreChanges\/0: Git pathspecs have no negation, braces or extglobs/);
    }
  });

  it('should reject changelog type settings that the preset ignores', function () {
    const changelogTypes = [{type: 'chore', hidden: true}];
    assert.throws(() => parseConfig({changelogTypes}), /changelogTypes\/0\/hidden: unknown key/);
  });

  it('should reject a revision it cannot read', function () {
    assert.throws(() => parseConfig({schemaRev: CURRENT_SCHEMA_REV + 1}), /newer than .* update @appium\/releaser/);
    assert.throws(() => parseConfig({schemaRev: '1'}), /schemaRev must be a whole number, not "1"/);
  });

  it('should describe the current revision in the schema', async function () {
    const schema = JSON.parse(await readFile(SCHEMA_FILE, 'utf8'));
    assert.equal(schema.properties.schemaRev.const, CURRENT_SCHEMA_REV);
  });

  describe('file', function () {
    let root: string;
    const file = () => path.join(root, CONFIG_FILE);
    const read = () => readFile(file(), 'utf8');

    beforeEach(async function () {
      root = await mkdtemp(path.join(tmpdir(), 'releaser-config-'));
    });

    afterEach(async function () {
      await rm(root, {recursive: true, force: true});
    });

    it('should load an outdated file with a warning', async function (t) {
      const warn = t.mock.method(process, 'emitWarning', () => {});
      await writeFile(file(), '{"allowBranches": ["main"]}');
      assert.deepEqual(await loadConfig(root), {...DEFAULTS, allowBranches: ['main']});
      assert.match(String(warn.mock.calls[0].arguments[0]), /schemaRev 0.*appium-releaser migrate/);
    });

    it('should not warn about a current or a missing file', async function (t) {
      const warn = t.mock.method(process, 'emitWarning', () => {});
      assert.deepEqual(await loadConfig(root), DEFAULTS);
      await writeFile(file(), JSON.stringify({schemaRev: CURRENT_SCHEMA_REV}));
      await loadConfig(root);
      assert.equal(warn.mock.callCount(), 0);
    });

    it('should rewrite an outdated file, keeping its indent', async function () {
      const before = '{\n    "allowBranches": ["main"],\n    "$schema": "x"\n}\n';
      await writeFile(file(), before);
      const dry = await migrateConfigFile(root, undefined, {dryRun: true});
      assert.equal(await read(), before);
      const done = await migrateConfigFile(root);
      assert.deepEqual([done?.from, done?.to], [0, CURRENT_SCHEMA_REV]);
      const expected = {$schema: 'x', schemaRev: CURRENT_SCHEMA_REV, allowBranches: ['main']};
      assert.equal(await read(), `${JSON.stringify(expected, null, 4)}\n`);
      assert.equal(dry?.content, await read());
    });

    it('should leave a current file as it is', async function () {
      const text = `{"schemaRev":${CURRENT_SCHEMA_REV}}`;
      await writeFile(file(), text);
      const result = await migrateConfigFile(root);
      assert.equal(result?.from, result?.to);
      assert.equal(await read(), text);
    });

    it('should not rewrite an invalid file', async function () {
      await writeFile(file(), '{"nope": true}');
      await assert.rejects(migrateConfigFile(root), /Invalid config .*nope: unknown key/);
      assert.equal(await read(), '{"nope": true}');
    });

    it('should have nothing to migrate without a file', async function () {
      assert.equal(await migrateConfigFile(root), undefined);
      await assert.rejects(migrateConfigFile(root, 'other.json'), {code: 'ENOENT'});
    });
  });
});

import assert from 'node:assert/strict';
import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {afterEach, beforeEach, describe, it} from 'node:test';

import {CONFIG_FILE, CURRENT_SCHEMA_REV, loadConfig, migrateConfigFile, parseConfig} from '../../lib/config/index.js';
import {migrateConfig} from '../../lib/config/migrations.js';

const DEFAULTS = {
  schemaRev: CURRENT_SCHEMA_REV,
  ignoreChanges: [],
  skipIfOnlyCommits: [],
  allowBranches: [],
  assets: {},
};
const SCHEMA_FILE = new URL('../../../schema/releaser.config.schema.json', import.meta.url);

describe('config', function () {
  const parse = (config: object) => parseConfig({schemaRev: CURRENT_SCHEMA_REV, ...config});

  it('should default to no rules', function () {
    assert.deepEqual(parse({}), DEFAULTS);
  });

  it('should accept every setting of the schema', function () {
    const config = {
      schemaRev: CURRENT_SCHEMA_REV,
      ignoreChanges: ['**/*.md'],
      skipIfOnlyCommits: ['chore(deps-dev)'],
      allowBranches: ['main'],
      assets: {a: ['out/a-v{version}.apk']},
      changelogTypes: [{type: 'chore', scope: 'deps-dev', section: 'Chores', effect: 'hidden'}],
    };
    assert.deepEqual(parseConfig({$schema: 'x', ...config}), config);
  });

  it('should accept unset keys, and its own result', function () {
    assert.deepEqual(parseConfig(parse({})), DEFAULTS);
    assert.deepEqual(parse({allowBranches: undefined, changelogTypes: undefined}), DEFAULTS);
    const changelogTypes = [{type: 'feat', scope: undefined}];
    assert.deepEqual(parse({changelogTypes}).changelogTypes, [{type: 'feat'}]);
  });

  it('should require files for each package with assets', function () {
    assert.throws(() => parse({assets: {a: []}}), /assets\/a: /);
    assert.throws(() => parse({assets: {a: 'x.apk'}}), /assets\/a: .*Expected "array"/);
    for (const glob of ['/tmp/x.apk', '../x.apk', 'out/../../x.apk', 'out/..']) {
      assert.throws(() => parse({assets: {a: [glob]}}), /assets\/a\/0: A path from the repository root/, glob);
    }
    assert.ok(parse({assets: {a: ['..x/y..z', './out/*.apk']}}));
  });

  it('should reject unknown keys', function () {
    assert.throws(() => parse({ignoreChange: []}), /ignoreChange: unknown key/);
  });

  it('should name the value that has the wrong shape', function () {
    assert.throws(() => parseConfig([]), /must be an object/);
    assert.throws(() => parse({allowBranches: 'main'}), /allowBranches: .*Expected "array"/);
    assert.throws(() => parse({skipIfOnlyCommits: ['']}), /skipIfOnlyCommits\/0: /);
    assert.throws(() => parse({changelogTypes: [{}]}), /changelogTypes\/0: .*"type"/);
    const changelogTypes = [{type: 'fix', effect: 'none'}];
    assert.throws(() => parse({changelogTypes}), /changelogTypes\/0\/effect: /);
  });

  it('should reject globs that git pathspecs cannot express', function () {
    for (const glob of ['!a', '*.{md,txt}', '**/*.+(txt|md)']) {
      const read = () => parse({ignoreChanges: [glob]});
      assert.throws(read, /ignoreChanges\/0: Git pathspecs have no negation, braces or extglobs/);
    }
  });

  it('should reject changelog type settings that the preset ignores', function () {
    const changelogTypes = [{type: 'chore', hidden: true}];
    assert.throws(() => parse({changelogTypes}), /changelogTypes\/0\/hidden: unknown key/);
  });

  it('should require a revision that it can read', function () {
    assert.throws(() => parseConfig({}), /schemaRev is missing; add "schemaRev": 1/);
    assert.throws(() => parse({schemaRev: CURRENT_SCHEMA_REV + 1}), /newer than .* update @appium\/releaser/);
    for (const schemaRev of [0, '1']) {
      assert.throws(() => parse({schemaRev}), /schemaRev must be a whole number from 1/);
    }
  });

  it('should run the migrations from the revision of the config on', function () {
    const append = (step: string) => (config: Record<string, unknown>) => ({
      ...config,
      steps: [...((config.steps as string[]) ?? []), step],
    });
    const migrations = [append('1 to 2'), append('2 to 3')];
    assert.deepEqual(migrateConfig({schemaRev: 2, $schema: 'x'}, migrations), {
      from: 2,
      config: {$schema: 'x', schemaRev: 3, steps: ['2 to 3']},
    });
    assert.deepEqual(migrateConfig({schemaRev: 1}, migrations).config.steps, ['1 to 2', '2 to 3']);
  });

  it('should describe the current revision in the schema', async function () {
    const schema = JSON.parse(await readFile(SCHEMA_FILE, 'utf8'));
    assert.equal(schema.properties.schemaRev.const, CURRENT_SCHEMA_REV);
  });

  describe('file', function () {
    let root: string;
    const getFile = () => path.join(root, CONFIG_FILE);
    const readText = () => readFile(getFile(), 'utf8');

    beforeEach(async function () {
      root = await mkdtemp(path.join(tmpdir(), 'releaser-config-'));
    });

    afterEach(async function () {
      await rm(root, {recursive: true, force: true});
    });

    it('should load a file, or the defaults without one', async function (t) {
      const warn = t.mock.method(process, 'emitWarning', () => {});
      assert.deepEqual(await loadConfig(root), DEFAULTS);
      await writeFile(getFile(), JSON.stringify({schemaRev: CURRENT_SCHEMA_REV, allowBranches: ['main']}));
      assert.deepEqual(await loadConfig(root), {...DEFAULTS, allowBranches: ['main']});
      assert.equal(warn.mock.callCount(), 0);
    });

    it('should reject a file without a revision', async function () {
      await writeFile(getFile(), '{}');
      await assert.rejects(loadConfig(root), /Invalid config .*schemaRev is missing/);
      await assert.rejects(migrateConfigFile(root), /Invalid config .*schemaRev is missing/);
    });

    it('should leave a current file as it is', async function () {
      const text = `{"schemaRev":${CURRENT_SCHEMA_REV}}`;
      await writeFile(getFile(), text);
      const result = await migrateConfigFile(root);
      assert.equal(result?.from, result?.to);
      assert.equal(await readText(), text);
    });

    it('should not rewrite an invalid file', async function () {
      const invalid = '{"schemaRev": 1, "nope": true}';
      await writeFile(getFile(), invalid);
      await assert.rejects(migrateConfigFile(root), /Invalid config .*nope: unknown key/);
      assert.equal(await readText(), invalid);
    });

    it('should have nothing to migrate without a file', async function () {
      assert.equal(await migrateConfigFile(root), undefined);
      await assert.rejects(migrateConfigFile(root, 'other.json'), {code: 'ENOENT'});
    });
  });
});

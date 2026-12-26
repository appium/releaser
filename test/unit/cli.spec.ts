import assert from 'node:assert/strict';
import {describe, it} from 'node:test';

import {runCli} from '../../lib/cli/index.js';
import {TestRepo} from './helpers/repo.js';

describe('cli', function () {
  it('should fail on an unknown command', async function (t) {
    const error = t.mock.method(console, 'error', () => {});
    assert.equal(await runCli(['release-everything']), 1);
    assert.match(String(error.mock.calls[0].arguments[0]), /Usage/);
  });

  it('should resolve a relative config against --cwd', async function (t) {
    const repo = await TestRepo.create();
    t.after(() => repo.remove());
    await repo.addPackage('a', {});
    await repo.writeJson('packages/a/my.json', {});
    await repo.commit('chore: init');
    t.mock.method(console, 'log', () => {});
    assert.equal(await runCli(['plan', '--cwd', `${repo.root}/packages/a`, '--config', 'my.json']), 0);
  });

  it('should report a dry run as JSON', async function (t) {
    const repo = await TestRepo.create();
    t.after(() => repo.remove());
    await repo.addPackage('a', {});
    await repo.commit('chore: init');
    const log = t.mock.method(console, 'log', () => {});
    assert.equal(await runCli(['version', '--dry-run', '--json', '--cwd', repo.root]), 0);
    const {outcome, releases} = JSON.parse(String(log.mock.calls[0].arguments[0]));
    assert.equal(outcome, 'dry-run');
    assert.deepEqual(
      releases.map(({tag}: {tag: string}) => tag),
      ['a@1.0.1'],
    );
  });

  it('should migrate an outdated config', async function (t) {
    const repo = await TestRepo.create();
    t.after(() => repo.remove());
    await repo.writeJson('releaser.config.json', {});
    const log = t.mock.method(console, 'log', () => {});
    assert.equal(await runCli(['migrate', '--cwd', repo.root]), 0);
    assert.match(String(log.mock.calls[0].arguments[0]), /from schemaRev 0 to 1/);
    assert.match(await repo.read('releaser.config.json'), /"schemaRev": 1/);
  });

  it('should reject options of another command', async function (t) {
    const error = t.mock.method(console, 'error', () => {});
    assert.equal(await runCli(['plan', '--dry-run']), 1);
    assert.equal(await runCli(['version', '--markdown']), 1);
    assert.match(String(error.mock.calls[1].arguments[0]), /--markdown does not apply to version/);
  });

  it('should print the usage', async function (t) {
    const log = t.mock.method(console, 'log', () => {});
    assert.equal(await runCli(['--help']), 0);
    assert.match(String(log.mock.calls[0].arguments[0]), /Usage/);
  });
});

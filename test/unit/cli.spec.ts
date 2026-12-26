import assert from 'node:assert/strict';
import {describe, it} from 'node:test';

import {runCli} from '../../lib/cli/index.js';

describe('cli', function () {
  it('should fail on an unknown command', async function (t) {
    const error = t.mock.method(console, 'error', () => {});
    assert.equal(await runCli(['release-everything']), 1);
    assert.match(String(error.mock.calls[0].arguments[0]), /Usage/);
  });

  it('should print the usage', async function (t) {
    const log = t.mock.method(console, 'log', () => {});
    assert.equal(await runCli(['--help']), 0);
    assert.match(String(log.mock.calls[0].arguments[0]), /Usage/);
  });
});

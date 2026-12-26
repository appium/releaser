import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {afterEach, beforeEach, describe, it} from 'node:test';

import {waitForPublishedVersion} from '../../lib/npm/index.js';
import {FakeRegistry} from './helpers/registry.js';

describe('npm', function () {
  let registry: FakeRegistry;
  let root: string;

  beforeEach(async function () {
    registry = await FakeRegistry.start();
    root = await mkdtemp(path.join(tmpdir(), 'releaser-npm-'));
    registry.add('a', '1.0.0');
  });

  afterEach(async function () {
    await registry.stop();
    await rm(root, {recursive: true, force: true});
  });

  it('should keep waiting through errors of the registry', async function () {
    registry.failReads(2);
    await waitForPublishedVersion(root, 'a', '1.0.0', {waitMs: 30_000, intervalMs: 10});
  });

  it('should name the last error if the version never appears', async function () {
    const timing = {waitMs: 100, intervalMs: 10};
    await assert.rejects(waitForPublishedVersion(root, 'a', '2.0.0', timing), /a@2\.0\.0 did not appear[^:]*$/);
    registry.failReads(Number.MAX_SAFE_INTEGER);
    await assert.rejects(waitForPublishedVersion(root, 'a', '2.0.0', timing), /did not appear on the registry: .*500/s);
  });
});

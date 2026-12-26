import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';

// Serves `gh release view` and `gh release create` from a file next to itself.
const SCRIPT = `#!/usr/bin/env node
const {readFile, writeFile} = require('node:fs/promises');
const {execFile} = require('node:child_process');
const {text} = require('node:stream/consumers');
const {promisify} = require('node:util');

(async () => {
  const [, command, tag, ...flags] = process.argv.slice(2);
  const state = __dirname + '/releases.json';
  const releases = JSON.parse(await readFile(state, 'utf8'));
  if (command === 'view') {
    if (!releases[tag]) {
      console.error('release not found');
      process.exit(1);
    }
    return;
  }
  const repository = flags[flags.indexOf('--repo') + 1];
  // Like --verify-tag
  await promisify(execFile)('git', ['--git-dir', repository, 'rev-parse', '--verify', '--quiet', 'refs/tags/' + tag]);
  releases[tag] = {notes: await text(process.stdin), prerelease: flags.includes('--prerelease')};
  await writeFile(state, JSON.stringify(releases));
})();
`;

/** A `gh` on the PATH that keeps releases in a file. */
export class FakeGh {
  private constructor(
    private readonly dir: string,
    private readonly searchPath: string | undefined,
  ) {}

  static async install(): Promise<FakeGh> {
    const dir = await mkdtemp(path.join(tmpdir(), 'releaser-gh-'));
    await writeFile(path.join(dir, 'gh'), SCRIPT, {mode: 0o755});
    await writeFile(path.join(dir, 'releases.json'), '{}');
    const gh = new FakeGh(dir, process.env.PATH);
    process.env.PATH = [dir, process.env.PATH].join(path.delimiter);
    return gh;
  }

  async readReleases(): Promise<Record<string, {notes: string; prerelease: boolean}>> {
    return JSON.parse(await readFile(path.join(this.dir, 'releases.json'), 'utf8'));
  }

  async remove(): Promise<void> {
    process.env.PATH = this.searchPath;
    await rm(this.dir, {recursive: true, force: true});
  }
}

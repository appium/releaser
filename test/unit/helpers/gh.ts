import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';

// Serves `gh release view`, `create` and `upload` from files next to itself.
const SCRIPT = `#!/usr/bin/env node
const {readFile, writeFile} = require('node:fs/promises');
const {execFile} = require('node:child_process');
const {text} = require('node:stream/consumers');
const {promisify} = require('node:util');

(async () => {
  const [, command, tag, ...flags] = process.argv.slice(2);
  const state = __dirname + '/releases.json';
  const releases = JSON.parse(await readFile(state, 'utf8'));
  if (command !== 'create' && !releases[tag]) {
    console.error('release not found');
    process.exit(1);
  }
  if (command === 'view') {
    console.log(JSON.stringify({tagName: tag, assets: releases[tag].assets ?? []}));
    return;
  }
  if (command === 'upload') {
    const name = require('node:path').basename(flags[0]);
    await readFile(flags[0]);
    const assets = (releases[tag].assets ?? []).filter((asset) => !flags.includes('--clobber') || asset.name !== name);
    if (assets.some((asset) => asset.name === name)) {
      console.error('asset already exists: ' + name);
      process.exit(1);
    }
    const failures = JSON.parse(await readFile(__dirname + '/failures.json', 'utf8'));
    const failed = failures.includes(name);
    // As GitHub does, a failed upload leaves an empty asset behind.
    releases[tag].assets = [...assets, {name, state: failed ? 'starter' : 'uploaded'}];
    await writeFile(state, JSON.stringify(releases));
    if (failed) {
      await writeFile(__dirname + '/failures.json', JSON.stringify(failures.filter((one) => one !== name)));
      console.error('HTTP 502');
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
    await writeFile(path.join(dir, 'failures.json'), '[]');
    const gh = new FakeGh(dir, process.env.PATH);
    process.env.PATH = [dir, process.env.PATH].join(path.delimiter);
    return gh;
  }

  /** Fails the next upload of the asset called `name`. */
  async failUpload(name: string): Promise<void> {
    await writeFile(path.join(this.dir, 'failures.json'), JSON.stringify([name]));
  }

  async readReleases(): Promise<
    Record<string, {notes: string; prerelease: boolean; assets?: {name: string; state: string}[]}>
  > {
    return JSON.parse(await readFile(path.join(this.dir, 'releases.json'), 'utf8'));
  }

  async remove(): Promise<void> {
    process.env.PATH = this.searchPath;
    await rm(this.dir, {recursive: true, force: true});
  }
}

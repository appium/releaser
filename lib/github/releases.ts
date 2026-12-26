import path from 'node:path';

import {captureOutput} from '../exec/index.js';

// GitHub keeps such names; it turns other characters and surplus dots into single dots.
const KEPT_NAME = /^[\w@+-]+(\.[\w@+-]+)*$/;
// `gh release upload` reads these in a path as a label separator or a glob.
const GH_SYNTAX = /[#*?[]/;

/** The releases of a GitHub repository, through the `gh` CLI, which reads `GH_TOKEN`. */
export class GitHubReleases {
  private readonly repository: string;

  constructor(
    private readonly root: string,
    /** Remote URL or `owner/name`; `gh` would otherwise prefer an `upstream` remote. */
    repository: string,
  ) {
    // A token in the URL would show up in errors, which quote the command line.
    this.repository = repository.replace(/^([a-z][a-z\d+.-]*:\/\/)[^/]*@/i, '$1');
  }

  async hasRelease(tag: string): Promise<boolean> {
    return (await this.view(tag, 'tagName')) !== undefined;
  }

  /** The assets of the release of `tag`; unset if there is no release. */
  async findAssets(tag: string): Promise<{name: string; complete: boolean}[] | undefined> {
    const json = await this.view(tag, 'assets');
    if (json === undefined) {
      return undefined;
    }
    const {assets} = JSON.parse(json) as {assets: {name: string; state: string}[]};
    // A failed upload can leave an empty asset behind, in another state.
    return assets.map(({name, state}) => ({name, complete: state === 'uploaded'}));
  }

  /** `tag` must already be on the remote. */
  async createRelease({tag, notes, prerelease}: {tag: string; notes: string; prerelease: boolean}): Promise<void> {
    const flags = ['--title', tag, '--notes-file', '-', '--verify-tag', ...(prerelease ? ['--prerelease'] : [])];
    await this.run(['create', tag, ...flags], notes);
  }

  /** Throws if `file` would not arrive under its own name. */
  checkAsset(file: string): void {
    if (!KEPT_NAME.test(path.basename(file))) {
      throw new Error('GitHub would rename it; keep to letters, digits, `.`, `-`, `_`, `+` and `@` in the name');
    }
    if (GH_SYNTAX.test(file)) {
      throw new Error('`gh` cannot take a path with `#`, `*`, `?` or `[`');
    }
  }

  /** `replace` deletes an asset of the same name first. */
  async uploadAsset(tag: string, file: string, {replace = false} = {}): Promise<void> {
    await this.run(['upload', tag, file, ...(replace ? ['--clobber'] : [])]);
  }

  private async view(tag: string, field: string): Promise<string | undefined> {
    try {
      return await this.run(['view', tag, '--json', field]);
    } catch (err) {
      if (/release not found/i.test((err as {stderr?: string}).stderr ?? '')) {
        return undefined;
      }
      throw err;
    }
  }

  private run([command, ...args]: string[], input?: string): Promise<string> {
    return captureOutput('gh', ['release', command, ...args, '--repo', this.repository], this.root, {input});
  }
}

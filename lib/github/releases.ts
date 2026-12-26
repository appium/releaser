import {captureOutput} from '../exec/index.js';

/** The releases of a GitHub repository, through the `gh` CLI, which reads `GH_TOKEN`. */
export class GitHubReleases {
  constructor(
    private readonly root: string,
    /** Remote URL or `owner/name`; `gh` would otherwise prefer an `upstream` remote. */
    private readonly repository: string,
  ) {}

  async hasRelease(tag: string): Promise<boolean> {
    try {
      await this.run(['view', tag, '--json', 'tagName']);
      return true;
    } catch (err) {
      if (/release not found/i.test((err as {stderr?: string}).stderr ?? '')) {
        return false;
      }
      throw err;
    }
  }

  /** `tag` must already be on the remote. */
  async createRelease({tag, notes, prerelease}: {tag: string; notes: string; prerelease: boolean}): Promise<void> {
    const flags = ['--title', tag, '--notes-file', '-', '--verify-tag', ...(prerelease ? ['--prerelease'] : [])];
    await this.run(['create', tag, ...flags], notes);
  }

  private run([command, ...args]: string[], input?: string): Promise<string> {
    return captureOutput('gh', ['release', command, ...args, '--repo', this.repository], this.root, {input});
  }
}

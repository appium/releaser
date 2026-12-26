import {captureOutput} from '../exec/index.js';

// User settings that would change the output being parsed.
const SETTINGS = ['-c', 'core.quotePath=false', '-c', 'log.showSignature=false'];
// Lists a merge only if it differs from the automatic one, e.g. by resolving a conflict.
const SKIP_CLEAN_MERGES = ['--diff-merges=remerge', '--diff-filter=ACDMRT', '--no-patch'];

export interface PathQuery {
  /** Repo-relative directory. */
  dir: string;
  /** Globs to leave out; a glob without `/` matches by basename. */
  ignore: string[];
}

export class GitRepository {
  constructor(readonly root: string) {}

  /** The repository that `cwd` belongs to. */
  static async open(cwd: string): Promise<GitRepository> {
    const root = await new GitRepository(cwd).run('rev-parse', '--show-toplevel');
    return new GitRepository(root.trim());
  }

  async isShallow(): Promise<boolean> {
    return (await this.run('rev-parse', '--is-shallow-repository')).trim() === 'true';
  }

  async getRemoteUrl(remote: string): Promise<string> {
    return (await this.run('remote', 'get-url', remote)).trim();
  }

  /** Unset if `ref` has no such file. */
  async findFile(ref: string, file: string): Promise<string | undefined> {
    const found = await this.listLines('ls-tree', '--name-only', ref, '--', file);
    return found.length ? this.run('show', `${ref}:${file}`) : undefined;
  }

  /** The files of `ref`, without checking it out. */
  snapshot(ref: string): {listFiles(): Promise<string[]>; readFile(file: string): Promise<string>} {
    return {
      listFiles: () => this.listLines('ls-tree', '-r', '--name-only', ref),
      readFile: (file) => this.run('show', `${ref}:${file}`),
    };
  }

  listTags(): Promise<string[]> {
    return this.listLines('tag', '--list', '--no-column');
  }

  /** Tags reachable from `ref`. */
  listMergedTags(ref: string): Promise<string[]> {
    return this.listLines('tag', '--no-column', '--merged', ref);
  }

  /** Files differing between `from` (an empty tree if unset) and `to`. */
  async listChangedFiles({from, to, ...paths}: PathQuery & {from?: string; to: string}): Promise<string[]> {
    const base = from ?? (await this.run('hash-object', '-t', 'tree', '/dev/null')).trim();
    return this.listLines('diff', '--name-only', '--no-renames', base, to, '--', ...buildPathspecs(paths));
  }

  listCommitSubjects({from, to, ...paths}: PathQuery & {from: string; to: string}): Promise<string[]> {
    return this.listLines('log', ...SKIP_CLEAN_MERGES, '--format=%s', `${from}..${to}`, '--', ...buildPathspecs(paths));
  }

  async getHead(): Promise<string> {
    return (await this.run('rev-parse', 'HEAD')).trim();
  }

  async resolveTag(tag: string): Promise<string> {
    return (await this.run('rev-parse', `refs/tags/${tag}^{commit}`)).trim();
  }

  /** Unset if HEAD is detached. */
  async getBranch(): Promise<string | undefined> {
    return (await this.run('branch', '--show-current')).trim() || undefined;
  }

  /** Tracked files with changes, staged or not. */
  listUncommitted(): Promise<string[]> {
    return this.listLines('status', '--porcelain', '--untracked-files=no');
  }

  /** Those of `files` that exist without being tracked, ignored ones included. */
  listUntracked(files: string[]): Promise<string[]> {
    return this.listLines('ls-files', '--others', '--', ...files);
  }

  async isTracked(file: string): Promise<boolean> {
    return (await this.listLines('ls-files', '--', file)).length > 0;
  }

  /** Fetches the remote branch and tells whether it has commits that HEAD lacks. */
  async isBehind(remote: string, branch: string): Promise<boolean> {
    await this.run('fetch', '--quiet', remote, `refs/heads/${branch}`);
    return Number(await this.run('rev-list', '--count', 'HEAD..FETCH_HEAD')) > 0;
  }

  /** Whether the branch that `isBehind` fetched last holds `commit`. */
  async isFetched(commit: string): Promise<boolean> {
    return Number(await this.run('rev-list', '--count', `FETCH_HEAD..${commit}`)) === 0;
  }

  /** Subjects of the commits that the fetched branch has and HEAD lacks. */
  listFetchedSubjects(): Promise<string[]> {
    return this.listLines('log', '--format=%s', 'HEAD..FETCH_HEAD');
  }

  async fastForward(): Promise<void> {
    await this.run('merge', '--quiet', '--ff-only', 'FETCH_HEAD');
  }

  async fetchTags(remote: string): Promise<void> {
    await this.run('fetch', '--quiet', '--tags', remote);
  }

  async stage(files: string[]): Promise<void> {
    await this.run('add', '--', ...files);
  }

  async commit(message: string): Promise<void> {
    await this.run('commit', '--message', message);
  }

  /** Creates an annotated tag of HEAD, with its name as the message. */
  async createTag(tag: string): Promise<void> {
    await this.run('tag', '--annotate', '--message', tag, tag);
  }

  async deleteTags(tags: string[]): Promise<void> {
    if (tags.length) {
      await this.run('tag', '--delete', ...tags);
    }
  }

  /** Pushes HEAD to `branch` together with `tags`: either all of them arrive or none does. */
  async push(remote: string, branch: string, tags: string[]): Promise<void> {
    const refs = [`HEAD:refs/heads/${branch}`, ...tags.map((tag) => `refs/tags/${tag}`)];
    await this.run('push', '--atomic', '--no-verify', remote, ...refs);
  }

  /** Moves the branch back to `commit` and reverts tracked files to it; untracked files stay. */
  async restore(commit: string): Promise<void> {
    await this.run('reset', '--quiet', commit);
    await this.run('checkout', '--quiet', '--', '.');
  }

  private run(...args: string[]): Promise<string> {
    return captureOutput('git', [...SETTINGS, ...args], this.root);
  }

  private async listLines(...args: string[]): Promise<string[]> {
    return (await this.run(...args)).split('\n').filter(Boolean);
  }
}

function buildPathspecs({dir, ignore}: PathQuery): string[] {
  const excludes = ignore.map((glob) => `:(exclude,glob)${glob.includes('/') ? glob : `**/${glob}`}`);
  return [dir, ...excludes];
}

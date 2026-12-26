import {execFile} from 'node:child_process';
import {promisify} from 'node:util';

const execFileAsync = promisify(execFile);
const MAX_OUTPUT = 64 * 1024 * 1024;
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

  private async run(...args: string[]): Promise<string> {
    const {stdout} = await execFileAsync('git', [...SETTINGS, ...args], {cwd: this.root, maxBuffer: MAX_OUTPUT});
    return stdout;
  }

  private async listLines(...args: string[]): Promise<string[]> {
    return (await this.run(...args)).split('\n').filter(Boolean);
  }
}

function buildPathspecs({dir, ignore}: PathQuery): string[] {
  const excludes = ignore.map((glob) => `:(exclude,glob)${glob.includes('/') ? glob : `**/${glob}`}`);
  return [dir, ...excludes];
}

import {execFile} from 'node:child_process';
import {mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {promisify} from 'node:util';

const execFileAsync = promisify(execFile);
// Keeps the developer's git settings, such as commit signing, out of the fixtures.
const ENV = {
  ...process.env,
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 'test',
  GIT_AUTHOR_EMAIL: 'test@example.com',
  GIT_COMMITTER_NAME: 'test',
  GIT_COMMITTER_EMAIL: 'test@example.com',
};

/** A throwaway monorepo with `packages/*` workspaces. */
export class TestRepo {
  private constructor(readonly root: string) {}

  static async create(): Promise<TestRepo> {
    const repo = new TestRepo(await mkdtemp(path.join(tmpdir(), 'releaser-')));
    await repo.runGit('init', '--initial-branch=main');
    await repo.writeJson('package.json', {name: 'root', private: true, workspaces: ['packages/*']});
    return repo;
  }

  async runGit(...args: string[]): Promise<string> {
    const {stdout} = await execFileAsync('git', args, {cwd: this.root, env: ENV});
    return stdout;
  }

  async write(file: string, content: string): Promise<void> {
    const target = path.join(this.root, file);
    await mkdir(path.dirname(target), {recursive: true});
    await writeFile(target, content);
  }

  writeJson(file: string, value: unknown): Promise<void> {
    return this.write(file, `${JSON.stringify(value, null, 2)}\n`);
  }

  addPackage(dir: string, manifest: Record<string, unknown>): Promise<void> {
    return this.writeJson(`packages/${dir}/package.json`, {name: dir, version: '1.0.0', ...manifest});
  }

  async commit(subject: string): Promise<void> {
    await this.runGit('add', '-A');
    await this.runGit('commit', '--allow-empty', '-m', subject);
  }

  /** Changes a file of the package and commits it. */
  async change(dir: string, subject: string, file = 'index.js'): Promise<void> {
    await this.write(`packages/${dir}/${file}`, `// ${subject}\n`);
    await this.commit(subject);
  }

  async tag(...tags: string[]): Promise<void> {
    for (const tag of tags) {
      await this.runGit('tag', '-a', tag, '-m', tag);
    }
  }

  /** Signs commits with a throwaway key and makes `git log` show signatures. */
  async enableSignatures(): Promise<void> {
    const key = path.join(this.root, '.git', 'signing-key');
    await execFileAsync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-f', key]);
    const signers = `${key}.signers`;
    await writeFile(signers, `test@example.com ${await readFile(`${key}.pub`, 'utf8')}`);
    const settings = {
      'gpg.format': 'ssh',
      'gpg.ssh.allowedSignersFile': signers,
      'user.signingkey': `${key}.pub`,
      'commit.gpgsign': 'true',
      'log.showSignature': 'true',
    };
    for (const [name, value] of Object.entries(settings)) {
      await this.runGit('config', name, value);
    }
  }

  remove(): Promise<void> {
    return rm(this.root, {recursive: true, force: true});
  }
}

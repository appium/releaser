import {copyFile, glob, mkdir, readdir, readFile, rm, stat, writeFile} from 'node:fs/promises';
import path from 'node:path';

const LICENSE_FILE = /^licen[cs]e(\..+)?$/i;

/** The checked out files of a repository. */
export class WorkingTree {
  private readonly created = new Set<string>();

  constructor(readonly root: string) {}

  /** Unset if there is no such file. */
  async readFile(file: string): Promise<string | undefined> {
    try {
      return await readFile(path.join(this.root, file), 'utf8');
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        return undefined;
      }
      throw err;
    }
  }

  async writeFile(file: string, content: string): Promise<void> {
    if ((await this.readFile(file)) === undefined) {
      this.created.add(file);
    }
    const target = path.join(this.root, file);
    await mkdir(path.dirname(target), {recursive: true});
    await writeFile(target, content);
  }

  /** The files matching `pattern`, relative to the root. */
  async findFiles(pattern: string): Promise<string[]> {
    const files: string[] = [];
    for await (const file of glob(pattern, {cwd: this.root})) {
      if ((await stat(path.resolve(this.root, file))).isFile()) {
        files.push(file);
      }
    }
    return files.toSorted();
  }

  /** Runs `run` with the root license copied into `dir`, if that has none, as lerna does to publish. */
  async lendLicense<T>(dir: string, run: () => Promise<T>): Promise<T> {
    const [license, own] = await Promise.all([this.findLicense('.'), this.findLicense(dir)]);
    if (!license || own) {
      return run();
    }
    const copy = path.join(this.root, dir, license);
    await copyFile(path.join(this.root, license), copy);
    try {
      return await run();
    } finally {
      await rm(copy, {force: true});
    }
  }

  /** Deletes the files that did not exist before they were written. */
  async removeCreated(): Promise<void> {
    await Promise.all([...this.created].map((file) => rm(path.join(this.root, file), {force: true})));
    this.created.clear();
  }

  private async findLicense(dir: string): Promise<string | undefined> {
    return (await readdir(path.join(this.root, dir))).find((file) => LICENSE_FILE.test(file));
  }
}

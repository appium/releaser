import {mkdir, readFile, rm, writeFile} from 'node:fs/promises';
import path from 'node:path';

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

  /** Deletes the files that did not exist before they were written. */
  async removeCreated(): Promise<void> {
    await Promise.all([...this.created].map((file) => rm(path.join(this.root, file), {force: true})));
    this.created.clear();
  }
}

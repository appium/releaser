import {execFile, spawn} from 'node:child_process';
import {promisify} from 'node:util';

const execFileAsync = promisify(execFile);
const MAX_OUTPUT = 64 * 1024 * 1024;

export interface VisibleOptions {
  cwd: string;
  env?: NodeJS.ProcessEnv;
  /** Run `command` as a shell script; it takes no `args` then. */
  shell?: boolean;
}

/** Runs a command and returns its stdout. */
export async function captureOutput(command: string, args: string[], cwd: string): Promise<string> {
  const {stdout} = await execFileAsync(command, args, {cwd, maxBuffer: MAX_OUTPUT});
  return stdout;
}

/** Runs a command showing its output, on stderr so that our stdout stays machine-readable. */
export function runVisibly(command: string, args: string[], options: VisibleOptions): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {...options, stdio: ['ignore', 2, 2]});
    child.on('error', reject);
    child.on('close', (code, signal) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`${[command, ...args].join(' ')} failed in ${options.cwd} (${signal ?? `code ${code}`})`));
      }
    });
  });
}

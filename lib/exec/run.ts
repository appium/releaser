import {execFile, spawn} from 'node:child_process';
import {promisify} from 'node:util';

const execFileAsync = promisify(execFile);
const MAX_OUTPUT = 64 * 1024 * 1024;

export interface CaptureOptions {
  /** Passed to the command on stdin. */
  input?: string;
  /** Run `command` as a shell script; it takes no `args` then. */
  shell?: boolean;
}

export interface VisibleOptions {
  cwd: string;
  env?: NodeJS.ProcessEnv;
  /** Run `command` as a shell script; it takes no `args` then. */
  shell?: boolean;
  /** Also collect the output, which the error of a failed command then carries as `output`. */
  capture?: boolean;
}

/** Runs a command and returns its stdout. */
export async function captureOutput(
  command: string,
  args: string[],
  cwd: string,
  {input, shell}: CaptureOptions = {},
): Promise<string> {
  const running = execFileAsync(command, args, {cwd, shell, maxBuffer: MAX_OUTPUT});
  if (input !== undefined) {
    // A command that fails early may not read it; its exit code tells why.
    running.child.stdin?.on('error', () => {});
    running.child.stdin?.end(input);
  }
  const {stdout} = await running;
  return String(stdout);
}

/** Runs a command showing its output, on stderr so that our stdout stays machine-readable. */
export function runVisibly(command: string, args: string[], {capture, ...options}: VisibleOptions): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {...options, stdio: capture ? ['ignore', 'pipe', 'pipe'] : ['ignore', 2, 2]});
    const chunks: Buffer[] = [];
    for (const stream of [child.stdout, child.stderr]) {
      stream?.on('data', (chunk: Buffer) => {
        chunks.push(chunk);
        process.stderr.write(chunk);
      });
    }
    child.on('error', reject);
    child.on('close', (code, signal) => {
      if (code === 0) {
        resolve();
      } else {
        const message = `${[command, ...args].join(' ')} failed in ${options.cwd} (${signal ?? `code ${code}`})`;
        reject(Object.assign(new Error(message), {output: Buffer.concat(chunks).toString()}));
      }
    });
  });
}

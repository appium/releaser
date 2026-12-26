import {appendFile} from 'node:fs/promises';

/** Appends `name=<JSON>` lines to the output file of a GitHub Actions step. */
export function appendOutputs(file: string, outputs: Record<string, unknown>): Promise<void> {
  const lines = Object.entries(outputs).map(([name, value]) => `${name}=${JSON.stringify(value)}\n`);
  return appendFile(file, lines.join(''));
}

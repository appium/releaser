import {appendFile} from 'node:fs/promises';

/** Appends `name=<JSON>` lines to the output file of a GitHub Actions step. */
export function appendOutputs(file: string, outputs: Record<string, string[]>): Promise<void> {
  const lines = Object.entries(outputs).map(([name, values]) => `${name}=${JSON.stringify(values)}\n`);
  return appendFile(file, lines.join(''));
}

import {appendOutputs} from '../files/index.js';

/** Hands lists to later steps of a GitHub Actions job; does nothing outside of one. */
export async function writeStepOutputs(outputs: Record<string, string[]>): Promise<void> {
  const file = process.env.GITHUB_OUTPUT;
  if (file) {
    await appendOutputs(file, outputs);
  }
}

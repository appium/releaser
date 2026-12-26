import {appendOutputs} from '../files/index.js';

/** Hands values to later steps of a GitHub Actions job; does nothing outside of one. */
export async function writeStepOutputs(outputs: Record<string, unknown>): Promise<void> {
  const file = process.env.GITHUB_OUTPUT;
  if (file) {
    await appendOutputs(file, outputs);
  }
}

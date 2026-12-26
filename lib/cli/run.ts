import path from 'node:path';
import {parseArgs} from 'node:util';

import {openProject, planRelease} from '../commands/index.js';
import {renderMarkdown, renderText} from '../report/index.js';

const USAGE = `Usage: appium-releaser plan [options]

Shows what a release of HEAD would publish. Writes nothing.

  --json             machine-readable output
  --markdown         pull request summary
  --preid <id>       release changed packages as prereleases
  --graduate         release prerelease packages as stable
  --config <file>    defaults to releaser.config.json in the repo root
  --cwd <dir>        repository to work on
  -h, --help         show this help`;

/** Runs the CLI and returns its exit code. */
export async function runCli(args: string[]): Promise<number> {
  try {
    console.log(await execute(args));
    return 0;
  } catch (err) {
    console.error((err as Error).message);
    return 1;
  }
}

/** The output of the command that `args` describe. */
async function execute(args: string[]): Promise<string> {
  const {values, positionals} = parseArgs({
    args,
    allowPositionals: true,
    options: {
      json: {type: 'boolean'},
      markdown: {type: 'boolean'},
      preid: {type: 'string'},
      graduate: {type: 'boolean'},
      config: {type: 'string'},
      cwd: {type: 'string'},
      help: {type: 'boolean', short: 'h'},
    },
  });
  if (values.help) {
    return USAGE;
  }
  if (positionals.length !== 1 || positionals[0] !== 'plan') {
    throw new Error(USAGE);
  }
  if (values.json && values.markdown) {
    throw new Error('--json and --markdown are mutually exclusive');
  }
  const cwd = values.cwd ?? process.cwd();
  // A relative `--config` means relative to the caller, not to the repo root.
  const project = await openProject(cwd, values.config && path.resolve(cwd, values.config));
  const plan = await planRelease({...project, preid: values.preid, graduate: values.graduate});
  if (values.json) {
    return JSON.stringify(plan, null, 2);
  }
  return values.markdown ? renderMarkdown(plan) : renderText(plan);
}

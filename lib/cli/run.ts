import path from 'node:path';
import {parseArgs} from 'node:util';

import {openProject, planRelease, versionRelease, type VersionResult} from '../commands/index.js';
import {renderMarkdown, renderText} from '../report/index.js';

const USAGE = `Usage: appium-releaser <command> [options]

  plan               show what a release of HEAD would publish; writes nothing
  version            write versions and changelogs, commit, tag and push

  --preid <id>       release changed packages as prereleases
  --graduate         release prerelease packages as stable
  --json             machine-readable output
  --markdown         plan: pull request summary
  --dry-run          version: write the files without committing
  --config <file>    defaults to releaser.config.json in the repo root
  --cwd <dir>        repository to work on
  -h, --help         show this help`;

const OUTCOME_NOTES: Record<VersionResult['outcome'], string> = {
  released: 'Committed, tagged and pushed.',
  'dry-run': 'Dry run: the files are written, nothing is committed or pushed.',
  nothing: '',
  superseded: 'Nothing released: the remote branch has moved. The run for its new head releases these changes.',
};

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
      'dry-run': {type: 'boolean'},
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
  const [command] = positionals;
  if (positionals.length !== 1 || (command !== 'plan' && command !== 'version')) {
    throw new Error(USAGE);
  }
  // Ignoring a misplaced `--dry-run` or `--markdown` would surprise.
  const foreign = command === 'plan' ? 'dry-run' : 'markdown';
  if (values[foreign]) {
    throw new Error(`--${foreign} does not apply to ${command}`);
  }
  if (values.json && values.markdown) {
    throw new Error('--json and --markdown are mutually exclusive');
  }
  const cwd = values.cwd ?? process.cwd();
  // A relative `--config` means relative to the caller, not to the repo root.
  const project = await openProject(cwd, values.config && path.resolve(cwd, values.config));
  const options = {...project, preid: values.preid, graduate: values.graduate};
  if (command === 'version') {
    const result = await versionRelease({...options, dryRun: values['dry-run']});
    return values.json ? formatJson(result) : describeResult(result);
  }
  const plan = await planRelease(options);
  if (values.json) {
    return formatJson(plan);
  }
  return values.markdown ? renderMarkdown(plan) : renderText(plan);
}

function describeResult({outcome, ...plan}: VersionResult): string {
  const note = OUTCOME_NOTES[outcome];
  if (outcome === 'superseded') {
    return note;
  }
  return note ? `${renderText(plan)}\n${note}` : renderText(plan);
}

function formatJson(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

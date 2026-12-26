import path from 'node:path';
import {parseArgs} from 'node:util';

import {migrateProjectConfig, openProject} from '../commands/index.js';
import {HANDLERS, type Outcome} from './handlers.js';

const USAGE = `Usage: appium-releaser <command> [options]

  plan               show what a release of HEAD would publish; writes nothing
  version            write versions and changelogs, commit, tag and push
  github-release     create the GitHub releases missing for the current versions
  publish            publish the current versions that npm lacks
  upload-assets      upload the declared files that GitHub releases lack
  release            version, github-release and publish
  migrate            rewrite an outdated config file in the current format

  --preid <id>       release changed packages as prereleases
  --graduate         release prerelease packages as stable
  --package <name>   upload-assets: only for this package
  --tag <name>       publish, release: npm dist-tag, \`latest\` if unset
  --json             machine-readable output
  --markdown         plan: pull request summary
  --dry-run          version, release: write the files without committing
                     publish, github-release, upload-assets: only report what is missing
                     migrate: print the new config without writing it
  --config <file>    defaults to releaser.config.json in the repo root
  --cwd <dir>        repository to work on
  -h, --help         show this help`;

// Besides `--config`, `--cwd` and `--help`.
const COMMAND_OPTIONS = {
  plan: ['preid', 'graduate', 'json', 'markdown'],
  version: ['preid', 'graduate', 'json', 'dry-run'],
  'github-release': ['json', 'dry-run'],
  publish: ['tag', 'json', 'dry-run'],
  'upload-assets': ['package', 'json', 'dry-run'],
  release: ['preid', 'graduate', 'tag', 'json', 'dry-run'],
  migrate: ['dry-run'],
};

/** Runs the CLI and returns its exit code. */
export async function runCli(args: string[]): Promise<number> {
  try {
    const {output, failed} = await execute(args);
    console.log(output);
    return failed ? 1 : 0;
  } catch (err) {
    console.error((err as Error).message);
    return 1;
  }
}

/** Runs the command that `args` describe. */
async function execute(args: string[]): Promise<Outcome> {
  const {command, values} = parseCommand(args);
  if (!command) {
    return {output: USAGE};
  }
  const cwd = values.cwd ?? process.cwd();
  // A relative `--config` means relative to the caller, not to the repo root.
  const configFile = values.config && path.resolve(cwd, values.config);
  if (command === 'migrate') {
    return {output: await migrate(cwd, configFile, values['dry-run'])};
  }
  const project = await openProject(cwd, configFile);
  const {preid, graduate, tag: distTag, package: packageName, 'dry-run': dryRun, json, markdown} = values;
  return HANDLERS[command]({...project, preid, graduate, distTag, packageName, dryRun, json, markdown});
}

/** The command and options of `args`; no command means that help was asked for. */
function parseCommand(args: string[]) {
  const {values, positionals} = parseArgs({
    args,
    allowPositionals: true,
    options: {
      json: {type: 'boolean'},
      markdown: {type: 'boolean'},
      'dry-run': {type: 'boolean'},
      preid: {type: 'string'},
      graduate: {type: 'boolean'},
      tag: {type: 'string'},
      package: {type: 'string'},
      config: {type: 'string'},
      cwd: {type: 'string'},
      help: {type: 'boolean', short: 'h'},
    },
  });
  if (values.help) {
    return {values};
  }
  const command = positionals[0] as keyof typeof COMMAND_OPTIONS;
  if (positionals.length !== 1 || !Object.hasOwn(COMMAND_OPTIONS, command)) {
    throw new Error(USAGE);
  }
  // Ignoring a misplaced option, such as `--dry-run`, would surprise.
  const applicable = new Set([...COMMAND_OPTIONS[command], 'config', 'cwd']);
  const foreign = Object.keys(values).find((option) => !applicable.has(option));
  if (foreign) {
    throw new Error(`--${foreign} does not apply to ${command}`);
  }
  if (values.json && values.markdown) {
    throw new Error('--json and --markdown are mutually exclusive');
  }
  return {command, values};
}

async function migrate(cwd: string, configFile?: string, dryRun?: boolean): Promise<string> {
  const migration = await migrateProjectConfig(cwd, configFile, {dryRun});
  if (!migration) {
    return 'There is no config file to migrate.';
  }
  const {file, from, to, content} = migration;
  if (from === to) {
    return `${file} is up to date (schemaRev ${to}).`;
  }
  return dryRun ? content.trimEnd() : `Migrated ${file} from schemaRev ${from} to ${to}.`;
}

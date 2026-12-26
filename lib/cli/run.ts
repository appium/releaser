import path from 'node:path';
import {parseArgs} from 'node:util';

import {
  createGithubReleases,
  findPendingPublishes,
  migrateProjectConfig,
  openProject,
  planRelease,
  publishPackages,
  releasePackages,
  versionRelease,
} from '../commands/index.js';
import {renderMarkdown, renderText} from '../report/index.js';
import {
  describeGithubReleases,
  describePublish,
  describeRelease,
  describeVersion,
  writeGithubOutput,
} from './output.js';

const USAGE = `Usage: appium-releaser <command> [options]

  plan               show what a release of HEAD would publish; writes nothing
  version            write versions and changelogs, commit, tag and push
  github-release     create the GitHub releases missing for the current versions
  publish            publish the current versions that npm lacks
  release            version, github-release and publish
  migrate            rewrite an outdated config file in the current format

  --preid <id>       release changed packages as prereleases
  --graduate         release prerelease packages as stable
  --tag <name>       publish, release: npm dist-tag, \`latest\` if unset
  --json             machine-readable output
  --markdown         plan: pull request summary
  --dry-run          version, release: write the files without committing
                     publish, github-release: only report what is missing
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
  release: ['preid', 'graduate', 'tag', 'json', 'dry-run'],
  migrate: ['dry-run'],
};

/** What a command prints, and whether all of it worked. */
interface Outcome {
  output: string;
  failed?: boolean;
}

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
      config: {type: 'string'},
      cwd: {type: 'string'},
      help: {type: 'boolean', short: 'h'},
    },
  });
  if (values.help) {
    return {output: USAGE};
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
  const cwd = values.cwd ?? process.cwd();
  // A relative `--config` means relative to the caller, not to the repo root.
  const configFile = values.config && path.resolve(cwd, values.config);
  if (command === 'migrate') {
    return {output: await migrate(cwd, configFile, values['dry-run'])};
  }
  const project = await openProject(cwd, configFile);
  const dryRun = values['dry-run'];
  const options = {...project, preid: values.preid, graduate: values.graduate, distTag: values.tag, dryRun};
  const print = (result: unknown, describe: () => string) => (values.json ? formatJson(result) : describe());
  switch (command) {
    case 'plan': {
      const plan = await planRelease(options);
      if (!values.json) {
        return {output: values.markdown ? renderMarkdown(plan) : renderText(plan)};
      }
      // Only asked for here, as it needs the registry.
      const pendingPublish = await findPendingPublishes(project);
      const publicTags = plan.releases.filter((release) => !release.private).map(({tag}) => tag);
      const packages = [...publicTags, ...pendingPublish].map((spec) => spec.slice(0, spec.lastIndexOf('@')));
      await writeGithubOutput({packages: [...new Set(packages)]});
      return {output: formatJson({...plan, pendingPublish})};
    }
    case 'version': {
      const result = await versionRelease(options);
      if (result.outcome === 'released') {
        await writeGithubOutput({versioned: result.releases.map(({tag}) => tag)});
      }
      return {output: print(result, () => describeVersion(result))};
    }
    case 'github-release': {
      const result = await createGithubReleases(options);
      if (!dryRun) {
        await writeGithubOutput({released: result.created});
      }
      return {output: print(result, () => describeGithubReleases(result, dryRun)), failed: result.failed.length > 0};
    }
    case 'publish': {
      const result = await publishPackages(options);
      if (!dryRun) {
        await writeGithubOutput({published: result.published});
      }
      return {output: print(result, () => describePublish(result, dryRun)), failed: result.failed.length > 0};
    }
    case 'release': {
      const result = await releasePackages(options);
      const {version, github, npm} = result;
      if (!dryRun) {
        const versioned = version.outcome === 'released' ? version.releases.map(({tag}) => tag) : [];
        await writeGithubOutput({versioned, released: github.created, published: npm.published});
      }
      const failed = github.failed.length + npm.failed.length > 0;
      return {output: print(result, () => describeRelease(result)), failed};
    }
  }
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

function formatJson(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

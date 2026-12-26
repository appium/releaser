// Plans each historic `chore: publish` release from its parent commit and compares with what was released.
// Usage: npm run replay -- <repo> [--limit <n>]
import {execFile} from 'node:child_process';
import path from 'node:path';
import {parseArgs, promisify} from 'node:util';

import {planPastRelease} from '../build/lib/commands/index.js';
import {parseConfig} from '../build/lib/index.js';
import {getPrereleaseId, parseReleaseMessage} from '../build/lib/versions/index.js';

const SKIP_SCRIPT = 'scripts/lerna-skip-dev-deps.mjs';
const execFileAsync = promisify(execFile);

async function main() {
  const {values, positionals} = parseArgs({allowPositionals: true, options: {limit: {type: 'string'}}});
  if (positionals.length !== 1) {
    throw new Error('Usage: npm run replay -- <repo> [--limit <n>]');
  }
  const root = path.resolve(positionals[0]);
  const log = await runGit(
    root,
    'log',
    '--format=%H',
    '--grep=^chore: publish',
    ...(values.limit ? [`--max-count=${values.limit}`] : []),
  );
  const commits = log.split('\n').filter(Boolean);
  let matched = 0;
  // Sequential: each plan already runs many git processes.
  for (const commit of commits) {
    const differences = await replay(root, commit);
    if (differences.length) {
      const date = (await runGit(root, 'log', '-1', '--format=%cs', commit)).trim();
      console.log(`${commit.slice(0, 9)} ${date}\n${differences.map((d) => `  ${d}`).join('\n')}`);
    } else {
      matched++;
    }
  }
  console.log(`\n${matched} of ${commits.length} releases match`);
  return matched === commits.length ? 0 : 1;
}

/** Differences between the plan for the parent of `commit` and the versions `commit` released. */
async function replay(root, commit) {
  const released = parseReleaseMessage(await runGit(root, 'log', '-1', '--format=%B', commit));
  if (!released.size) {
    return ['the commit message lists no releases'];
  }
  const ref = `${commit}^`;
  try {
    const config = await buildHistoricConfig(root, ref);
    const options = {root, config, ref};
    let plan = await planPastRelease(options);
    // `--preid` and `--graduate` are manual flags; infer them from releases that entered or left a prerelease.
    const changes = plan.releases
      .filter((r) => released.has(r.name))
      .map((r) => ({before: getPrereleaseId(r.from), after: getPrereleaseId(released.get(r.name))}));
    const preid = changes.find(({before, after}) => after && after !== before)?.after;
    const graduate = changes.some(({before, after}) => before && !after);
    if (preid || graduate) {
      plan = await planPastRelease({...options, preid, graduate: !preid && graduate});
    }
    const planned = new Map(plan.releases.map((r) => [r.name, r.to]));
    return [...new Set([...released.keys(), ...planned.keys()])]
      .toSorted((a, b) => a.localeCompare(b))
      .filter((name) => released.get(name) !== planned.get(name))
      .map((name) => `${name}: released ${released.get(name) ?? '-'}, planned ${planned.get(name) ?? '-'}`);
  } catch (err) {
    return [`failed: ${err.message.split('\n')[0]}`];
  }
}

/** The config equivalent to the lerna setup at `ref`. */
async function buildHistoricConfig(root, ref) {
  const lerna = JSON.parse(await runGit(root, 'show', `${ref}:lerna.json`));
  const skipsDevDeps = await runGit(root, 'cat-file', '-e', `${ref}:${SKIP_SCRIPT}`).then(
    () => true,
    () => false,
  );
  return parseConfig({
    ignoreChanges: lerna.ignoreChanges ?? [],
    skipIfOnlyCommits: skipsDevDeps ? ['chore(deps-dev)'] : [],
    // Preset 10 spells `hidden: true` as `effect: 'hidden'`.
    changelogTypes: lerna.changelogPreset?.types?.map(({hidden, ...type}) =>
      hidden ? {...type, effect: 'hidden'} : type,
    ),
  });
}

async function runGit(root, ...args) {
  const {stdout} = await execFileAsync('git', args, {cwd: root, maxBuffer: 16 * 1024 * 1024});
  return stdout;
}

process.exitCode = await main();

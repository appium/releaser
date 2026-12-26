// Plans each historic `chore: publish` release from its parent commit and compares with what was released.
// With `--apply` it also versions the parent in a throwaway clone and compares the files with the release commit.
// Usage: npm run replay -- <repo> [--limit <n>] [--apply]
import {execFile} from 'node:child_process';
import {mkdtemp, readFile, rm, symlink, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {parseArgs, promisify} from 'node:util';

import {planPastRelease} from '../build/lib/commands/index.js';
import {parseConfig, versionRelease} from '../build/lib/index.js';
import {getPrereleaseId, parseReleaseMessage} from '../build/lib/versions/index.js';

const SKIP_SCRIPT = 'scripts/lerna-skip-dev-deps.mjs';
const execFileAsync = promisify(execFile);

async function main() {
  const options = {limit: {type: 'string'}, apply: {type: 'boolean'}};
  const {values, positionals} = parseArgs({allowPositionals: true, options});
  if (positionals.length !== 1) {
    throw new Error('Usage: npm run replay -- <repo> [--limit <n>] [--apply]');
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
    const differences = await (values.apply ? replayFiles(root, commit) : replay(root, commit));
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
    const {plan} = await planAsReleased({root, config, ref}, released);
    const planned = new Map(plan.releases.map((r) => [r.name, r.to]));
    return [...new Set([...released.keys(), ...planned.keys()])]
      .toSorted((a, b) => a.localeCompare(b))
      .filter((name) => released.get(name) !== planned.get(name))
      .map((name) => `${name}: released ${released.get(name) ?? '-'}, planned ${planned.get(name) ?? '-'}`);
  } catch (err) {
    return [`failed: ${err.message.split('\n')[0]}`];
  }
}

/** The plan for `options`, with the manual flags that `released` shows were used. */
async function planAsReleased(options, released) {
  const plan = await planPastRelease(options);
  // `--preid` and `--graduate` are manual flags; infer them from releases that entered or left a prerelease.
  const changes = plan.releases
    .filter((r) => released.has(r.name))
    .map((r) => ({before: getPrereleaseId(r.from), after: getPrereleaseId(released.get(r.name))}));
  const preid = changes.find(({before, after}) => after && after !== before)?.after;
  const graduate = changes.some(({before, after}) => before && !after);
  if (!preid && !graduate) {
    return {plan, flags: {}};
  }
  const flags = {preid, graduate: !preid && graduate};
  return {plan: await planPastRelease({...options, ...flags}), flags};
}

/** Differences between the files of a dry run on the parent of `commit` and those of `commit`, dates aside. */
async function replayFiles(root, commit) {
  const released = parseReleaseMessage(await runGit(root, 'log', '-1', '--format=%B', commit));
  if (!released.size) {
    return ['the commit message lists no releases'];
  }
  const base = await mkdtemp(path.join(tmpdir(), 'releaser-replay-'));
  const clone = path.join(base, 'repo');
  const searchPath = process.env.PATH;
  try {
    // Scripts find their tools and imports in the dependencies of the source checkout.
    await symlink(path.join(root, 'node_modules'), path.join(base, 'node_modules'));
    process.env.PATH = [path.join(root, 'node_modules', '.bin'), searchPath].join(path.delimiter);
    await runGit(root, 'clone', '--quiet', '--shared', '--no-checkout', root, clone);
    const origin = (await runGit(root, 'config', '--get', 'remote.origin.url')).trim();
    await runGit(clone, 'remote', 'set-url', 'origin', origin);
    await runGit(clone, 'checkout', '--quiet', '--detach', `${commit}^`);
    // Tags of this and later releases did not exist yet.
    const tags = (await runGit(clone, 'tag', '--no-merged', 'HEAD')).split('\n').filter(Boolean);
    if (tags.length) {
      await runGit(clone, 'tag', '--delete', ...tags);
    }
    await dropBuildScript(clone);
    const config = await buildHistoricConfig(clone, 'HEAD');
    const {flags} = await planAsReleased({root: clone, config, ref: 'HEAD'}, released);
    await versionRelease({root: clone, config, ...flags, dryRun: true});
    return await compareFiles(clone, commit);
  } catch (err) {
    return [`failed: ${err.message.split('\n')[0]}`];
  } finally {
    process.env.PATH = searchPath;
    await rm(base, {recursive: true, force: true});
  }
}

/** A root `preversion` rebuild changes no tracked file and needs installed dependencies. */
async function dropBuildScript(clone) {
  const file = path.join(clone, 'package.json');
  const text = await readFile(file, 'utf8');
  const manifest = JSON.parse(text);
  if (!manifest.scripts?.preversion) {
    return;
  }
  delete manifest.scripts.preversion;
  await writeFile(file, `${JSON.stringify(manifest, null, 2)}\n`);
  const identity = ['-c', 'user.name=replay', '-c', 'user.email=replay@localhost', '-c', 'commit.gpgsign=false'];
  await runGit(clone, ...identity, 'commit', '--quiet', '--no-verify', '-m', 'chore: replay', 'package.json');
}

async function compareFiles(clone, commit) {
  await runGit(clone, 'add', '--all');
  const listNames = async (...args) =>
    (await runGit(clone, 'diff', '--name-only', ...args)).split('\n').filter(Boolean);
  const files = new Set([...(await listNames(`${commit}^`, commit)), ...(await listNames('--cached'))]);
  const read = async (ref, file) => {
    try {
      return (await runGit(clone, 'show', `${ref}:${file}`)).replace(/\(\d{4}-\d{2}-\d{2}\)/g, '(date)');
    } catch {
      return '';
    }
  };
  const differences = [];
  for (const file of files) {
    const [released, ours] = await Promise.all([read(commit, file), read('', file)]);
    if (released !== ours) {
      differences.push(`${file}: ${describeDifference(released, ours)}`);
    }
  }
  return differences;
}

/** The first line that differs. */
function describeDifference(released, ours) {
  const [a, b] = [released.split('\n'), ours.split('\n')];
  const i = a.findIndex((line, index) => line !== b[index]);
  const line = i === -1 ? a.length : i;
  return `line ${line + 1}: released ${JSON.stringify(a[line] ?? '')}, ours ${JSON.stringify(b[line] ?? '')}`;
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

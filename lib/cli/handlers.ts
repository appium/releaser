import {
  createGithubReleases,
  planRelease,
  previewPublishes,
  type Project,
  publishPackages,
  releasePackages,
  versionRelease,
  writeStepOutputs,
} from '../commands/index.js';
import {renderMarkdown, renderText} from '../report/index.js';
import {describeGithubReleases, describePublish, describeRelease, describeVersion} from './output.js';

/** What a command prints, and whether all of it worked. */
export interface Outcome {
  output: string;
  failed?: boolean;
}

/** A parsed command line. */
export interface Invocation extends Project {
  preid?: string;
  graduate?: boolean;
  distTag?: string;
  dryRun?: boolean;
  json?: boolean;
  markdown?: boolean;
}

/** The commands working on a project, by name. */
export const HANDLERS = {
  plan: runPlan,
  version: runVersion,
  'github-release': runGithubRelease,
  publish: runPublish,
  release: runRelease,
};

async function runPlan(invocation: Invocation): Promise<Outcome> {
  const plan = await planRelease(invocation);
  if (!invocation.json) {
    return {output: invocation.markdown ? renderMarkdown(plan) : renderText(plan)};
  }
  // Only asked for here, as it needs the registry.
  const {pendingPublish, packages} = await previewPublishes(invocation, plan);
  await writeStepOutputs({packages});
  return {output: formatJson({...plan, pendingPublish})};
}

async function runVersion(invocation: Invocation): Promise<Outcome> {
  const result = await versionRelease(invocation);
  if (result.outcome === 'released') {
    await writeStepOutputs({versioned: result.releases.map(({tag}) => tag)});
  }
  return {output: invocation.json ? formatJson(result) : describeVersion(result)};
}

async function runGithubRelease(invocation: Invocation): Promise<Outcome> {
  const {dryRun, json} = invocation;
  const result = await createGithubReleases(invocation);
  if (!dryRun) {
    await writeStepOutputs({released: result.created});
  }
  const output = json ? formatJson(result) : describeGithubReleases(result, dryRun);
  return {output, failed: result.failed.length > 0};
}

async function runPublish(invocation: Invocation): Promise<Outcome> {
  const {dryRun, json} = invocation;
  const result = await publishPackages(invocation);
  if (!dryRun) {
    await writeStepOutputs({published: result.published});
  }
  return {output: json ? formatJson(result) : describePublish(result, dryRun), failed: result.failed.length > 0};
}

async function runRelease(invocation: Invocation): Promise<Outcome> {
  const {dryRun, json} = invocation;
  const result = await releasePackages(invocation);
  const {version, github, npm} = result;
  if (!dryRun) {
    const versioned = version.outcome === 'released' ? version.releases.map(({tag}) => tag) : [];
    await writeStepOutputs({versioned, released: github.created, published: npm.published});
  }
  const output = json ? formatJson(result) : describeRelease(result, dryRun);
  return {output, failed: github.failed.length + npm.failed.length > 0};
}

function formatJson(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

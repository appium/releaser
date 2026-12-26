import {appendFile} from 'node:fs/promises';

import type {ReleaseResult, VersionResult} from '../commands/index.js';
import type {PublishReport} from '../publishing/index.js';
import type {ReleasesReport} from '../releases/index.js';
import {renderText} from '../report/index.js';

const OUTCOME_NOTES: Record<VersionResult['outcome'], string> = {
  released: 'Committed, tagged and pushed.',
  'dry-run': 'Dry run: the files are written, nothing is committed or pushed.',
  nothing: '',
  superseded: 'Nothing released: the remote branch has moved. The run for its new head releases these changes.',
};

export function describeVersion({outcome, ...plan}: VersionResult): string {
  const note = OUTCOME_NOTES[outcome];
  if (outcome === 'superseded') {
    return note;
  }
  return note ? `${renderText(plan)}\n${note}` : renderText(plan);
}

export function describeGithubReleases({created, failed}: ReleasesReport, dryRun?: boolean): string {
  const title = dryRun ? 'GitHub releases to create:' : 'Created GitHub releases:';
  return [
    ...(created.length ? [title, ...created.map((tag) => ` - ${tag}`)] : ['No GitHub releases are missing.']),
    ...failed.map(({spec, reason}) => `Failed to release ${spec}: ${reason}`),
  ].join('\n');
}

export function describePublish({published, failed, untagged}: PublishReport, dryRun?: boolean): string {
  const title = dryRun ? 'Packages to publish:' : 'Published:';
  const nothing = dryRun ? 'Nothing to publish.' : 'Nothing was published.';
  return [
    ...(published.length ? [title, ...published.map((spec) => ` - ${spec}`)] : [nothing]),
    ...failed.map(({spec, reason}) => `Failed to publish ${spec}: ${reason}`),
    ...untagged.map((spec) => `Left out ${spec}: it has no tag, so it is not released yet`),
  ].join('\n');
}

export function describeRelease({version, github, npm}: ReleaseResult): string {
  if (version.outcome === 'superseded') {
    return describeVersion(version);
  }
  const dryRun = version.outcome === 'dry-run';
  return [describeVersion(version), describeGithubReleases(github, dryRun), describePublish(npm, dryRun)].join('\n\n');
}

/** Hands lists to later steps of a GitHub Actions job, as JSON; does nothing outside of one. */
export async function writeGithubOutput(outputs: Record<string, string[]>): Promise<void> {
  const file = process.env.GITHUB_OUTPUT;
  if (file) {
    const lines = Object.entries(outputs).map(([name, values]) => `${name}=${JSON.stringify(values)}\n`);
    await appendFile(file, lines.join(''));
  }
}

import semver from 'semver';

import {formatTag} from '../versions/index.js';
import {extractNotes} from './notes.js';
import type {ReleasesInput, ReleasesReport} from './types.js';

/** Creates the releases that the tags of the current versions lack. */
export async function createMissingReleases(input: ReleasesInput): Promise<ReleasesReport> {
  const {workspaces, tags, host, changelogs, tagFormat, dryRun} = input;
  const existing = new Set(tags);
  const report: ReleasesReport = {created: [], failed: []};
  for (const {name, version, dir} of workspaces) {
    const tag = formatTag(name, version, tagFormat);
    if (!existing.has(tag)) {
      continue;
    }
    try {
      if (await host.hasRelease(tag)) {
        continue;
      }
      if (!dryRun) {
        const notes = extractNotes((await changelogs.readChangelog(dir, tag)) ?? '', version);
        await host.createRelease({tag, notes, prerelease: semver.prerelease(version) !== null});
      }
      report.created.push(tag);
    } catch (err) {
      report.failed.push({name, spec: tag, reason: (err as Error).message});
    }
  }
  return report;
}

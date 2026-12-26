import path from 'node:path';

import {ConventionalChangelog, type Preset} from 'conventional-changelog';
import createPreset from 'conventional-changelog-conventionalcommits';

import type {CommitType} from '../versions/index.js';
import {UnsignedLogGitClient} from './git-client.js';

export interface ChangelogRequest {
  root: string;
  /** Repo-relative package directory; its manifest must already hold the new version. */
  dir: string;
  /** What the tags of this package start with, before the version. */
  tagPrefix: string;
  /** Tag of the release being written, and of the one before it. */
  tag: string;
  previousTag?: string;
}

/** The changelog section for the commits touching a package since its previous release. */
export async function renderChangelogEntry(
  {root, dir, tagPrefix, tag, previousTag}: ChangelogRequest,
  types?: CommitType[],
): Promise<string> {
  // Numeric issues only, else e.g. `Driver#isProxy()` gets a link. The option is missing from the preset's types.
  // An explicit `types: undefined` would replace the preset's defaults.
  const config = {issuePattern: /\d+/, ...(types && {types})} as Parameters<typeof createPreset>[0];
  const generator = new ConventionalChangelog(new UnsignedLogGitClient(root))
    .config(createPreset(config) as Preset)
    .readPackage(path.join(root, dir, 'package.json'))
    .context({currentTag: tag, previousTag, linkCompare: Boolean(previousTag)})
    // Without the prefix, any version-like tag would pass for the previous release.
    .tags({prefix: tagPrefix})
    .commits({path: dir, from: previousTag, to: 'HEAD'});
  let entry = '';
  for await (const chunk of generator.write()) {
    entry += chunk;
  }
  if (!previousTag) {
    return entry;
  }
  // The preset percent-encodes `@` and `/` of tag names in the compare link, which lerna did not.
  const encoded = `${encodeURIComponent(previousTag)}...${encodeURIComponent(tag)}`;
  return entry.replace(encoded, `${previousTag}...${tag}`);
}

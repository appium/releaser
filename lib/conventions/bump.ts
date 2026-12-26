import {ConventionalGitClient} from '@conventional-changelog/git-client';
import createPreset from 'conventional-changelog-conventionalcommits';
import {Bumper} from 'conventional-recommended-bump';

import type {BumpLevel, CommitType} from '../versions/index.js';

export interface CommitRange {
  root: string;
  /** Repo-relative directory the commits must touch. */
  dir: string;
  /** Exclusive start; the whole history if unset. */
  from?: string;
  to: string;
}

export interface Recommendation {
  level: BumpLevel;
  /** Commit subjects. */
  commits: string[];
}

/** Bump level from the conventional commits of a range; `patch` if none is releasable. */
export async function recommendBump({root, dir, from, to}: CommitRange, types?: CommitType[]): Promise<Recommendation> {
  // An explicit `types: undefined` would replace the preset's defaults.
  const preset = createPreset(types && {types}) as Parameters<Bumper['config']>[0] & {
    whatBump: Parameters<Bumper['bump']>[0];
  };
  // `to` is passed through to `git log`, but is missing from the declared parameters.
  const range = {path: dir, to} as {path: string};
  const result = await new Bumper(new UnsignedLogGitClient(root))
    .config(preset)
    .commits(range)
    .tag(from ?? '')
    .bump(preset.whatBump);
  return {
    level: 'releaseType' in result && result.releaseType ? (result.releaseType as BumpLevel) : 'patch',
    commits: result.commits.map((commit) => commit.header ?? '').filter(Boolean),
  };
}

/** Signature output, as with `log.showSignature`, would be parsed as the commit header. */
class UnsignedLogGitClient extends ConventionalGitClient {
  override execStream(...args: Parameters<ConventionalGitClient['execStream']>) {
    return super.execStream('-c', 'log.showSignature=false', ...args);
  }
}

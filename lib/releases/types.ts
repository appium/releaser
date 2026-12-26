import type {Workspace} from '../workspaces/index.js';

export interface ReleaseHost {
  hasRelease(tag: string): Promise<boolean>;
  createRelease(release: {tag: string; notes: string; prerelease: boolean}): Promise<void>;
}

export interface ChangelogSource {
  /** The changelog of the package in `dir` as of `tag`; unset if it has none. */
  readChangelog(dir: string, tag: string): Promise<string | undefined>;
}

export interface ReleasesInput {
  workspaces: Workspace[];
  /** Every tag of the repository. */
  tags: string[];
  host: ReleaseHost;
  changelogs: ChangelogSource;
  /** Only report what is missing. */
  dryRun?: boolean;
}

/** What creating GitHub releases did, or would do. */
export interface ReleasesReport {
  /** Tags of the created releases. */
  created: string[];
  failed: {name: string; spec: string; reason: string}[];
}

import type {Workspace} from '../workspaces/index.js';

export interface ReleaseHost {
  hasRelease(tag: string): Promise<boolean>;
  createRelease(release: {tag: string; notes: string; prerelease: boolean}): Promise<void>;
}

/** Where the assets of releases live. */
export interface AssetHost {
  /** The assets of the release of `tag`; unset if there is no release. */
  findAssets(tag: string): Promise<{name: string; complete: boolean}[] | undefined>;
  /** Throws if `file` would not arrive under its own name. */
  checkAsset(file: string): void;
  /** `replace` deletes an asset of the same name first. */
  uploadAsset(tag: string, file: string, options: {replace: boolean}): Promise<void>;
}

/** Finds the build outputs to upload. */
export interface AssetFiles {
  /** The files matching a glob from the repository root. */
  findFiles(pattern: string): Promise<string[]>;
}

/** Guards against attaching a build of other code than the released one. */
export interface AssetHistory {
  /** Whether the package in `dir` has changed since `tag`. */
  hasChangedSince(dir: string, tag: string): Promise<boolean>;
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
  /** Name of the release tags; `{name}@{version}` if unset. */
  tagFormat?: string;
  /** Only report what is missing. */
  dryRun?: boolean;
}

/** What creating GitHub releases did, or would do. */
export interface ReleasesReport {
  /** Tags of the created releases. */
  created: string[];
  failed: {name: string; spec: string; reason: string}[];
}

/** What to check the releases for. */
export interface AssetsInput {
  workspaces: Workspace[];
  /** Every tag of the repository. */
  tags: string[];
  /** Globs of the files each release should carry, by package name; `{version}` stands for its version. */
  assets: Record<string, string[]>;
  host: AssetHost;
  /** Name of the release tags; `{name}@{version}` if unset. */
  tagFormat?: string;
}

/** What to upload, and from where. */
export interface UploadInput extends AssetsInput {
  files: AssetFiles;
  history: AssetHistory;
  /** Upload for this package only. */
  packageName?: string;
  /** Only report what would be uploaded. */
  dryRun?: boolean;
}

/** The release of a current version that lacks declared assets. */
export interface MissingAssets {
  name: string;
  tag: string;
  /** The globs that no asset matches. */
  patterns: string[];
}

/** What uploading assets did, or would do. */
export interface AssetsReport {
  uploaded: {tag: string; file: string}[];
  failed: {name: string; spec: string; reason: string}[];
}

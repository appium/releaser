import type {BumpLevel} from '../versions/index.js';
import type {Workspace} from '../workspaces/index.js';

export interface PlanRules {
  /** Globs of files that do not make a package "changed"; a glob without `/` matches by basename. */
  ignoreChanges: string[];
  /** A package whose commits all start with one of these is not released on its own. */
  skipIfOnlyCommits: string[];
}

export interface HistoryQuery {
  /** Package directory, repo-relative. */
  dir: string;
  /** Tag to start after; the whole history if unset. */
  since?: string;
}

/** The history of the commit being released, as far as planning needs it. */
export interface ReleaseHistory {
  /** Files of the package differing from `since` (all of them if unset), minus the ignored ones. */
  listChangedFiles(query: HistoryQuery & {ignore: string[]}): Promise<string[]>;
  /** Subjects of the commits since `since` touching files that are not ignored. */
  listCommitSubjects(query: Required<HistoryQuery> & {ignore: string[]}): Promise<string[]>;
  /** Ignore globs deliberately do not apply to the bump level. */
  recommendBump(query: HistoryQuery): Promise<{level: BumpLevel; commits: string[]}>;
}

export interface PlanInput {
  workspaces: Workspace[];
  /** Tags reachable from the commit being released. */
  tags: string[];
  /** Every tag of the repository, reachable or not. */
  allTags: string[];
  history: ReleaseHistory;
  rules: PlanRules;
  /** Name of the release tags; `{name}@{version}` if unset. */
  tagFormat?: string;
  /** Release changed packages as prereleases with this id. */
  preid?: string;
  /** Release packages that are on a prerelease as stable. */
  graduate?: boolean;
  /** Plan versions that are already tagged, to replay past releases. */
  allowExistingTags?: boolean;
}

/** A package to release. */
export interface PlannedRelease {
  name: string;
  dir: string;
  private: boolean;
  from: string;
  to: string;
  tag: string;
  lastTag?: string;
  level: BumpLevel;
  /** Whether the package's own files changed. */
  changed: boolean;
  /** Released local dependencies of this package. */
  dependencies: string[];
  /** Subjects of the commits that decided the bump level. */
  commits: string[];
}

/** A changed package that is held back. */
export interface SkippedPackage {
  name: string;
  reason: string;
}

/** What a release would publish and what it holds back. */
export interface Plan {
  releases: PlannedRelease[];
  skipped: SkippedPackage[];
}

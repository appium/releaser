import type {Workspace} from '../workspaces/index.js';

/** `exists`: npm has the version already, or is processing it; `conflict`: worth another attempt. */
export type PublishAttempt = 'published' | 'exists' | 'conflict';

export interface PublishRegistry {
  listVersions(name: string): Promise<string[]>;
  publish(dir: string, distTag?: string): Promise<PublishAttempt>;
  /** Resolves once the registry serves the version, and fails if that takes too long. */
  waitForVersion(name: string, version: string): Promise<void>;
}

export interface PublishHistory {
  /** Whether the package holds releasable changes on top of `tag`. */
  hasChangedSince(dir: string, tag: string): Promise<boolean>;
}

export interface QueueInput {
  workspaces: Workspace[];
  /** Every tag of the repository. */
  tags: string[];
  history: PublishHistory;
  registry: PublishRegistry;
  /** Name of the release tags; `{name}@{version}` if unset. */
  tagFormat?: string;
}

/** A package version missing from the registry. */
export interface PendingPackage {
  name: string;
  version: string;
  dir: string;
  /** `name@version`. */
  spec: string;
}

/** A package that was not published, and why. */
export interface PublishFailure {
  name: string;
  spec: string;
  reason: string;
}

/** What the registry lacks of the current versions. */
export interface PublishQueue {
  /** Safe to publish, dependencies first. */
  ready: PendingPackage[];
  /** The content differs from what the tag of the version marks. */
  blocked: PublishFailure[];
  /** Never tagged, so not released yet. */
  untagged: string[];
}

/** What publishing did, or would do. */
export interface PublishReport {
  /** `name@version` of the published packages. */
  published: string[];
  failed: PublishFailure[];
  untagged: string[];
}

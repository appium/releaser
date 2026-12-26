import semver from 'semver';

import {collectWithDependents, mapDependents, type Workspace} from '../workspaces/index.js';
import type {PendingPackage, PublishQueue, PublishRegistry, PublishReport} from './types.js';

const MAX_ATTEMPTS = 3;

export interface PublishInput {
  queue: PublishQueue;
  workspaces: Workspace[];
  registry: PublishRegistry;
  /** npm dist-tag; `latest` if unset. */
  distTag?: string;
}

/** Publishes the queue in order, leaving out the dependents of what fails. */
export async function publishQueue({queue, workspaces, registry, distTag}: PublishInput): Promise<PublishReport> {
  const dependents = mapDependents(workspaces);
  const failed = [...queue.blocked];
  const published: string[] = [];
  for (const pending of queue.ready) {
    const {name, spec} = pending;
    const broken = collectWithDependents(
      failed.map((failure) => failure.name),
      dependents,
    );
    if (broken.has(name)) {
      failed.push({name, spec, reason: 'a dependency was not published'});
      continue;
    }
    try {
      await publishPackage(pending, registry, distTag);
      published.push(spec);
    } catch (err) {
      failed.push({name, spec, reason: (err as Error).message});
    }
  }
  return {published, failed, untagged: queue.untagged};
}

/** npm refuses a prerelease without a dist-tag, which is best found out before anything happens. */
export function assertDistTag(versions: string[], distTag?: string): void {
  const prereleases = distTag ? [] : versions.filter((version) => semver.prerelease(version));
  if (prereleases.length) {
    throw new Error(`Prereleases need a dist-tag, pass --tag: ${prereleases.join(', ')}`);
  }
}

async function publishPackage(
  {name, version, dir}: PendingPackage,
  registry: PublishRegistry,
  distTag?: string,
): Promise<void> {
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const result = await registry.publish(dir, distTag);
    if (result === 'published') {
      return;
    }
    if (result === 'exists') {
      return registry.waitForVersion(name, version);
    }
  }
  throw new Error(`the transparency log rejected the provenance ${MAX_ATTEMPTS} times`);
}

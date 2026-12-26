import semver from 'semver';

import {collectWithDependents, mapDependents, type Workspace} from '../workspaces/index.js';
import type {PendingPackage, PublishQueue, PublishRegistry, PublishReport} from './types.js';

const MAX_ATTEMPTS = 3;
const TAG_NAME = /^[a-z][\w.-]*$/i;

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
  const versions = queue.ready.map(({version}) => version);
  const failed = [...queue.blocked];
  const published: string[] = [];
  // Accepted by npm but not served yet, by package name; only dependents have to wait for them.
  const waiting = new Map<string, Promise<void>>();
  for (const pending of queue.ready) {
    const {name, version, spec} = pending;
    const dependencies = [...waiting].filter(([other]) => collectWithDependents([other], dependents).has(name));
    await Promise.all(dependencies.map(([, settled]) => settled));
    const broken = collectWithDependents(
      failed.map((failure) => failure.name),
      dependents,
    );
    if (broken.has(name)) {
      failed.push({name, spec, reason: 'a dependency was not published'});
      continue;
    }
    const fail = (err: unknown) => void failed.push({name, spec, reason: (err as Error).message});
    const awaitAppearance = async () => {
      try {
        await registry.waitForVersion(name, version);
        published.push(spec);
      } catch (err) {
        fail(err);
      }
    };
    try {
      if ((await uploadPackage(pending, registry, selectDistTag(version, versions, distTag))) === 'published') {
        published.push(spec);
      } else {
        waiting.set(name, awaitAppearance());
      }
    } catch (err) {
      fail(err);
    }
  }
  await Promise.all(waiting.values());
  return {published, failed, untagged: queue.untagged};
}

/** npm refuses tags that read as a version range, such as `v1`; best found out before anything happens. */
export function assertDistTag(distTag?: string): void {
  if (distTag !== undefined && (!TAG_NAME.test(distTag) || semver.validRange(distTag))) {
    throw new Error(`Invalid dist-tag: ${JSON.stringify(distTag)}; it must be a name that is no version range`);
  }
}

/** For versions about to be created, which would be stuck without the dist-tag npm requires. */
export function assertPrereleasesTagged(versions: string[], distTag?: string): void {
  const prereleases = distTag ? [] : versions.filter(isPrerelease);
  if (prereleases.length) {
    throw new Error(`Prereleases need a dist-tag, pass --tag: ${prereleases.join(', ')}`);
  }
}

/** The dist-tag is for the prereleases if there are any, so that stable leftovers still reach `latest`. */
function selectDistTag(version: string, queued: string[], distTag?: string): string | undefined {
  return isPrerelease(version) || !queued.some(isPrerelease) ? distTag : undefined;
}

function isPrerelease(version: string): boolean {
  return semver.prerelease(version) !== null;
}

/** `accepted`: npm has the version but may not serve it yet. */
async function uploadPackage(
  {dir}: PendingPackage,
  registry: PublishRegistry,
  distTag?: string,
): Promise<'published' | 'accepted'> {
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const result = await registry.publish(dir, distTag);
    if (result !== 'conflict') {
      return result === 'published' ? 'published' : 'accepted';
    }
  }
  throw new Error(`the transparency log rejected the provenance ${MAX_ATTEMPTS} times`);
}

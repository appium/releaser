import semver from 'semver';

import {formatTag} from '../versions/index.js';
import {collectWithDependents, mapDependents, sortByDependencies, type Workspace} from '../workspaces/index.js';
import type {PendingPackage, PublishQueue, QueueInput} from './types.js';

/** The current versions of public packages that are missing from the registry. */
export async function findUnpublished(input: QueueInput): Promise<PublishQueue> {
  const {workspaces, tags, history, registry, tagFormat} = input;
  const existing = new Set(tags);
  const packages = orderPublicWorkspaces(workspaces);
  const published = await Promise.all(packages.map(({name}) => registry.listVersions(name)));

  const queue: PublishQueue = {ready: [], blocked: [], untagged: []};
  for (const [index, {name, version, dir}] of packages.entries()) {
    if (published[index].includes(version)) {
      continue;
    }
    const spec = formatTag(name, version);
    const tag = formatTag(name, version, tagFormat);
    if (!existing.has(tag)) {
      queue.untagged.push(spec);
    } else if (await history.hasChangedSince(dir, tag)) {
      // Publishing would put other code under the version than its tag marks.
      const reason = `the package has changed since the tag ${tag}; release it, or publish from the tag`;
      queue.blocked.push({name, spec, reason});
    } else {
      queue.ready.push({name, version, dir, spec});
    }
  }
  return blockDependents(queue, workspaces);
}

/** Without a dist-tag npm refuses prereleases; blocking them lets the rest of the queue go ahead. */
export function blockPrereleases(queue: PublishQueue, workspaces: Workspace[], distTag?: string): PublishQueue {
  const isRefused = ({version}: PendingPackage) => !distTag && semver.prerelease(version) !== null;
  const reason = 'a prerelease needs a dist-tag, pass --tag';
  const refused = queue.ready.filter(isRefused).map(({name, spec}) => ({name, spec, reason}));
  const ready = queue.ready.filter((pending) => !isRefused(pending));
  return blockDependents({...queue, ready, blocked: [...queue.blocked, ...refused]}, workspaces);
}

function blockDependents(queue: PublishQueue, workspaces: Workspace[]): PublishQueue {
  const affected = collectWithDependents(
    queue.blocked.map(({name}) => name),
    mapDependents(workspaces),
  );
  const reason = 'a dependency was not published';
  const held = queue.ready.filter(({name}) => affected.has(name)).map(({name, spec}) => ({name, spec, reason}));
  return {
    ...queue,
    ready: queue.ready.filter(({name}) => !affected.has(name)),
    blocked: [...queue.blocked, ...held],
  };
}

/**
 * Orders public packages dependencies-first, following transitive paths through private workspaces
 * without letting a cycle through a private workspace override a direct public dependency.
 */
function orderPublicWorkspaces(workspaces: Workspace[]): Workspace[] {
  const publicWorkspaces = workspaces.filter((workspace) => !workspace.private);
  const byName = new Map(workspaces.map((workspace) => [workspace.name, workspace]));
  const publicNames = new Set(publicWorkspaces.map(({name}) => name));

  const isPubliclyReachable = (from: string, target: string): boolean => {
    const seen = new Set<string>([from]);
    for (const current of seen) {
      for (const dep of byName.get(current)?.dependencies.keys() ?? []) {
        if (!publicNames.has(dep)) {
          continue;
        }
        if (dep === target) {
          return true;
        }
        seen.add(dep);
      }
    }
    return false;
  };

  const effectiveDeps = new Map<string, string[]>();
  for (const workspace of publicWorkspaces) {
    const deps = new Set<string>();
    const visitedPrivate = new Set<string>();
    for (const dep of workspace.dependencies.keys()) {
      if (publicNames.has(dep)) {
        deps.add(dep);
      } else if (byName.has(dep)) {
        visitedPrivate.add(dep);
      }
    }
    for (const privateName of visitedPrivate) {
      for (const dep of byName.get(privateName)?.dependencies.keys() ?? []) {
        if (publicNames.has(dep)) {
          if (dep !== workspace.name && !isPubliclyReachable(dep, workspace.name)) {
            deps.add(dep);
          }
        } else if (byName.has(dep)) {
          visitedPrivate.add(dep);
        }
      }
    }
    effectiveDeps.set(workspace.name, [...deps]);
  }

  return sortByDependencies(publicWorkspaces, ({name}) => effectiveDeps.get(name) ?? []);
}

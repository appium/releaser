import {formatTag} from '../versions/index.js';
import {sortByDependencies} from '../workspaces/index.js';
import type {PublishQueue, QueueInput} from './types.js';

/** The current versions of public packages that are missing from the registry. */
export async function findUnpublished({workspaces, tags, history, registry}: QueueInput): Promise<PublishQueue> {
  const existing = new Set(tags);
  const packages = sortByDependencies(
    workspaces.filter((workspace) => !workspace.private),
    ({dependencies}) => dependencies.keys(),
  );
  const published = await Promise.all(packages.map(({name}) => registry.listVersions(name)));

  const queue: PublishQueue = {ready: [], blocked: [], untagged: []};
  for (const [index, {name, version, dir}] of packages.entries()) {
    if (published[index].includes(version)) {
      continue;
    }
    const spec = formatTag(name, version);
    if (!existing.has(spec)) {
      queue.untagged.push(spec);
    } else if (await history.hasChangedSince(dir, spec)) {
      // Publishing would put other code under the version than its tag marks.
      const reason = `the package has changed since the tag ${spec}; release it, or publish from the tag`;
      queue.blocked.push({name, spec, reason});
    } else {
      queue.ready.push({name, version, dir, spec});
    }
  }
  return queue;
}

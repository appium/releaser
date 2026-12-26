import type {ReleaserConfig} from '../config/index.js';
import {GitRepository} from '../git/index.js';
import {listPublishedVersions, publishPackage, waitForPublishedVersion} from '../npm/index.js';
import {detectChange} from '../planning/index.js';
import {
  assertDistTag,
  findUnpublished,
  publishQueue,
  type PublishQueue,
  type PublishRegistry,
  type PublishReport,
} from '../publishing/index.js';
import {readWorkspaces, type Workspace} from '../workspaces/index.js';
import {createHistory} from './history.js';

export interface PublishOptions {
  /** Repository root. */
  root: string;
  config: ReleaserConfig;
  /** npm dist-tag; `latest` if unset. */
  distTag?: string;
  /** Only report what would be published. */
  dryRun?: boolean;
}

/** Publishes the public packages whose current, tagged version the registry lacks. */
export async function publishPackages(options: PublishOptions): Promise<PublishReport> {
  const {root, distTag, dryRun} = options;
  const uncommitted = await new GitRepository(root).listUncommitted();
  if (uncommitted.length) {
    throw new Error(`The working tree has uncommitted changes:\n${uncommitted.join('\n')}`);
  }
  const {workspaces, registry, queue} = await readQueue(options);
  assertDistTag(
    queue.ready.map(({version}) => version),
    distTag,
  );
  if (dryRun) {
    return {published: queue.ready.map(({spec}) => spec), failed: queue.blocked, untagged: queue.untagged};
  }
  return publishQueue({queue, workspaces, registry, distTag});
}

/** The `name@version` of what `publish` would push from HEAD. */
export async function findPendingPublishes(options: PublishOptions): Promise<string[]> {
  const {queue} = await readQueue(options);
  return queue.ready.map(({spec}) => spec);
}

async function readQueue({
  root,
  config,
}: PublishOptions): Promise<{workspaces: Workspace[]; registry: PublishRegistry; queue: PublishQueue}> {
  const repository = new GitRepository(root);
  if (await repository.isShallow()) {
    throw new Error('The clone is shallow; fetch the full history and tags first');
  }
  const [workspaces, tags] = await Promise.all([readWorkspaces(repository.snapshot('HEAD')), repository.listTags()]);
  const registry: PublishRegistry = {
    listVersions: (name) => listPublishedVersions(root, name),
    publish: (dir, distTag) => publishPackage(root, dir, distTag),
    waitForVersion: (name, version) => waitForPublishedVersion(root, name, version),
  };
  const history = createHistory(repository, 'HEAD', config);
  const hasChangedSince = async (dir: string, tag: string) =>
    (await detectChange(history, config, {dir, since: tag})) === 'changed';
  const queue = await findUnpublished({workspaces, tags, registry, history: {hasChangedSince}});
  return {workspaces, registry, queue};
}

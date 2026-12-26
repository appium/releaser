import type {ReleaserConfig} from '../config/index.js';
import {WorkingTree} from '../files/index.js';
import {GitRepository} from '../git/index.js';
import {listPublishedVersions, publishPackage, waitForPublishedVersion} from '../npm/index.js';
import type {Plan} from '../planning/index.js';
import {
  assertDistTag,
  blockPrereleases,
  findUnpublished,
  publishQueue,
  type PublishQueue,
  type PublishRegistry,
  type PublishReport,
} from '../publishing/index.js';
import {assertTagFormat, parseTagName} from '../versions/index.js';
import {readWorkspaces, type Workspace} from '../workspaces/index.js';
import {createChangeCheck} from './history.js';

/** What to publish, and how. */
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
  assertDistTag(distTag);
  const uncommitted = await new GitRepository(root).listUncommitted();
  if (uncommitted.length) {
    throw new Error(`The working tree has uncommitted changes:\n${uncommitted.join('\n')}`);
  }
  const {workspaces, registry, queue: unpublished} = await readQueue(options);
  const queue = blockPrereleases(unpublished, workspaces, distTag);
  if (dryRun) {
    return {published: queue.ready.map(({spec}) => spec), failed: queue.blocked, untagged: queue.untagged};
  }
  return publishQueue({queue, workspaces, registry, distTag});
}

/** What `plan` adds about the registry: what is pending, and all packages a release would publish. */
export async function previewPublishes(
  options: PublishOptions,
  {releases}: Plan,
): Promise<{pendingPublish: string[]; packages: string[]}> {
  const {queue} = await readQueue(options);
  const pendingPublish = queue.ready.map(({spec}) => spec);
  const planned = releases.filter((release) => !release.private).map(({name}) => name);
  return {pendingPublish, packages: [...new Set([...planned, ...pendingPublish.map(parseTagName)])]};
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
  const {tagFormat} = config;
  assertTagFormat(workspaces.length, tagFormat);
  const tree = new WorkingTree(root);
  const registry: PublishRegistry = {
    listVersions: (name) => listPublishedVersions(root, name),
    publish: (dir, distTag) => tree.lendLicense(dir, () => publishPackage(root, dir, distTag)),
    waitForVersion: (name, version) => waitForPublishedVersion(root, name, version),
  };
  const history = {hasChangedSince: createChangeCheck(repository, config)};
  const queue = await findUnpublished({workspaces, tags, registry, history, tagFormat});
  return {workspaces, registry, queue};
}

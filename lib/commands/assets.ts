import {WorkingTree} from '../files/index.js';
import {GitRepository} from '../git/index.js';
import {type AssetsReport, findMissingAssets, type MissingAssets, uploadMissingAssets} from '../releases/index.js';
import {readReleaseState} from './github-release.js';
import {createChangeCheck} from './history.js';
import type {Project} from './project.js';

/** What to upload. */
export interface UploadAssetsOptions extends Project {
  /** Upload for this package only. */
  packageName?: string;
  /** Only report what would be uploaded. */
  dryRun?: boolean;
}

/** Uploads the declared files that the releases of the current versions lack. */
export async function uploadAssets({root, config, packageName, dryRun}: UploadAssetsOptions): Promise<AssetsReport> {
  const repository = new GitRepository(root);
  return uploadMissingAssets({
    ...(await readReleaseState(repository)),
    assets: config.assets,
    files: new WorkingTree(root),
    history: {hasChangedSince: createChangeCheck(repository, config)},
    packageName,
    dryRun,
  });
}

/** What `plan` adds about releases that lack declared assets. */
export async function findReleaseAssets({
  root,
  config,
}: {
  root: string;
  config: ReleaserConfig;
}): Promise<MissingAssets[]> {
  // Spares a repository without assets the need for `gh`.
  if (!Object.keys(config.assets).length) {
    return [];
  }
  return findMissingAssets({...(await readReleaseState(new GitRepository(root))), assets: config.assets});
}

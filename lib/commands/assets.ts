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
  const hasChangedSince = createChangeCheck(repository, config);
  const history = {
    // Without the commits since the tag, a change could pass for one that does not count.
    hasChangedSince: async (dir: string, tag: string) => {
      if ((await repository.isShallow()) && (await repository.resolveTag(tag)) !== (await repository.getHead())) {
        throw new Error(`the clone is shallow; fetch the full history, or check out ${tag}`);
      }
      return hasChangedSince(dir, tag);
    },
  };
  return uploadMissingAssets({
    ...(await readReleaseState(repository, config)),
    assets: config.assets,
    files: new WorkingTree(root),
    history,
    packageName,
    dryRun,
  });
}

/** What `plan` adds about releases that lack declared assets. */
export async function findReleaseAssets({root, config}: Project): Promise<MissingAssets[]> {
  // Spares a repository without assets the need for `gh`.
  if (!Object.keys(config.assets).length) {
    return [];
  }
  const state = await readReleaseState(new GitRepository(root), config);
  return findMissingAssets({...state, assets: config.assets});
}

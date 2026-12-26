import {type ConfigMigration, loadConfig, migrateConfigFile, type ReleaserConfig} from '../config/index.js';
import {GitRepository} from '../git/index.js';

/** A repository to release. */
export interface Project {
  root: string;
  config: ReleaserConfig;
}

/** The repository that `cwd` belongs to, with its config. */
export async function openProject(cwd: string, configFile?: string): Promise<Project> {
  const {root} = await GitRepository.open(cwd);
  return {root, config: await loadConfig(root, configFile)};
}

/** Brings the config file of the repository that `cwd` belongs to up to date. */
export async function migrateProjectConfig(
  cwd: string,
  configFile?: string,
  options?: {dryRun?: boolean},
): Promise<ConfigMigration | undefined> {
  const {root} = await GitRepository.open(cwd);
  return migrateConfigFile(root, configFile, options);
}

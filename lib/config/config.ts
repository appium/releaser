import {readFile, writeFile} from 'node:fs/promises';
import path from 'node:path';

import type {CommitType} from '../versions/index.js';
import {CURRENT_SCHEMA_REV, migrateConfig} from './migrations.js';
import {assertMatchesSchema} from './validate.js';

/** The config file looked up in the repository root. */
export const CONFIG_FILE = 'releaser.config.json';

/** How a repository is released. */
export interface ReleaserConfig {
  /** Revision of the config format. */
  schemaRev: number;
  /** Globs of files that do not make a package "changed"; a glob without `/` matches by basename. */
  ignoreChanges: string[];
  /** A package whose commits all start with one of these is not released on its own. */
  skipIfOnlyCommits: string[];
  /** Globs of branches that may be released from; any if empty. */
  allowBranches: string[];
  /** Globs of the files each package's GitHub release should carry, by package name. */
  assets: Record<string, string[]>;
  changelogTypes?: CommitType[];
  /** Name of the release tags, with `{version}` and optionally `{name}`; `{name}@{version}` if unset. */
  tagFormat?: string;
}

/** What migrating the config file did, or would do. */
export interface ConfigMigration {
  file: string;
  /** `schemaRev` of the file before and after; equal if it was up to date. */
  from: number;
  to: number;
  /** The file in the current format. */
  content: string;
}

/**
 * Reads the config from `file`, or from the repo root; a missing default file means defaults. An
 * outdated file is migrated in memory, with a warning.
 */
export async function loadConfig(root: string, file?: string): Promise<ReleaserConfig> {
  const source = await readConfigFile(root, file);
  if (!source) {
    return parseConfig({schemaRev: CURRENT_SCHEMA_REV});
  }
  return describeFailure(source.configPath, () => {
    const {config, from} = readRaw(JSON.parse(source.text));
    if (from < CURRENT_SCHEMA_REV) {
      process.emitWarning(
        `${source.configPath} has schemaRev ${from}, the current one is ${CURRENT_SCHEMA_REV}. ` +
          'Run `appium-releaser migrate` to update it.',
        {type: 'ReleaserConfigWarning'},
      );
    }
    return config;
  });
}

/** Migrates and validates parsed JSON and applies defaults. */
export function parseConfig(raw: unknown): ReleaserConfig {
  return readRaw(raw).config;
}

/** Rewrites the config file in the current format. Unset if there is no file to migrate. */
export async function migrateConfigFile(
  root: string,
  file?: string,
  {dryRun = false} = {},
): Promise<ConfigMigration | undefined> {
  const source = await readConfigFile(root, file);
  if (!source) {
    return undefined;
  }
  const {configPath, text} = source;
  const {config, from} = describeFailure(configPath, () => {
    const migrated = migrateConfig(assertObject(JSON.parse(text)));
    assertMatchesSchema(migrated.config);
    return migrated;
  });
  const indent = /^[ \t]+/m.exec(text)?.[0] ?? '  ';
  const content = from === CURRENT_SCHEMA_REV ? text : `${JSON.stringify(config, null, indent)}\n`;
  if (content !== text && !dryRun) {
    await writeFile(configPath, content);
  }
  return {file: configPath, from, to: CURRENT_SCHEMA_REV, content};
}

function readRaw(raw: unknown): {config: ReleaserConfig; from: number} {
  // Code may set a key to `undefined`, which the validator throws on; a JSON round trip drops it.
  const {config, from} = migrateConfig(JSON.parse(JSON.stringify(assertObject(raw))));
  assertMatchesSchema(config);
  const {
    schemaRev,
    ignoreChanges = [],
    skipIfOnlyCommits = [],
    allowBranches = [],
    assets = {},
    changelogTypes,
    tagFormat,
  } = config as Partial<ReleaserConfig> & Pick<ReleaserConfig, 'schemaRev'>;
  const optional = {...(changelogTypes && {changelogTypes}), ...(tagFormat && {tagFormat})};
  return {config: {schemaRev, ignoreChanges, skipIfOnlyCommits, allowBranches, assets, ...optional}, from};
}

async function readConfigFile(root: string, file?: string): Promise<{configPath: string; text: string} | undefined> {
  const configPath = path.resolve(root, file ?? CONFIG_FILE);
  try {
    return {configPath, text: await readFile(configPath, 'utf8')};
  } catch (err) {
    if (!file && (err as NodeJS.ErrnoException).code === 'ENOENT') {
      return undefined;
    }
    throw err;
  }
}

/** Runs `read`, naming the file in its errors. */
function describeFailure<T>(configPath: string, read: () => T): T {
  try {
    return read();
  } catch (err) {
    throw new Error(`Invalid config ${configPath}: ${(err as Error).message}`, {cause: err});
  }
}

/** Migrations need an object to work on, so this comes before the schema. */
function assertObject(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('the config must be an object');
  }
  return value as Record<string, unknown>;
}

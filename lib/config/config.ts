import {readFile} from 'node:fs/promises';
import path from 'node:path';

import type {CommitType} from '../versions/index.js';

/** The config file looked up in the repository root. */
export const CONFIG_FILE = 'releaser.config.json';

/** How a repository is released. */
export interface ReleaserConfig {
  /** Globs of files that do not make a package "changed"; a glob without `/` matches by basename. */
  ignoreChanges: string[];
  /** A package whose commits all start with one of these is not released on its own. */
  skipIfOnlyCommits: string[];
  /** Globs of branches that may be released from; any if empty. */
  allowBranches: string[];
  changelogTypes?: CommitType[];
}

/** Reads the config from `file`, or from the repo root; a missing default file means defaults. */
export async function loadConfig(root: string, file?: string): Promise<ReleaserConfig> {
  const configPath = path.resolve(root, file ?? CONFIG_FILE);
  let text: string;
  try {
    text = await readFile(configPath, 'utf8');
  } catch (err) {
    if (!file && (err as NodeJS.ErrnoException).code === 'ENOENT') {
      return parseConfig({});
    }
    throw err;
  }
  try {
    return parseConfig(JSON.parse(text));
  } catch (err) {
    throw new Error(`Invalid config ${configPath}: ${(err as Error).message}`, {cause: err});
  }
}

/** Validates parsed JSON and applies defaults; throws on unknown keys. */
export function parseConfig(raw: unknown): ReleaserConfig {
  if (!isObject(raw)) {
    throw new Error('the config must be an object');
  }
  const {
    $schema: _schema,
    ignoreChanges = [],
    skipIfOnlyCommits = [],
    allowBranches = [],
    changelogTypes,
    ...rest
  } = raw;
  const unknown = Object.keys(rest);
  if (unknown.length) {
    throw new Error(`unknown keys: ${unknown.join(', ')}`);
  }
  assertStrings('ignoreChanges', ignoreChanges);
  assertStrings('skipIfOnlyCommits', skipIfOnlyCommits);
  assertStrings('allowBranches', allowBranches);
  // Git pathspecs have no negation, braces or extglobs.
  const unsupported = ignoreChanges.find((glob) => glob.startsWith('!') || /\{|[?*+@!]\(/.test(glob));
  if (unsupported) {
    throw new Error(`ignoreChanges does not support negation, braces or extglobs: ${unsupported}`);
  }
  if (changelogTypes !== undefined) {
    assertCommitTypes(changelogTypes);
  }
  return {ignoreChanges, skipIfOnlyCommits, allowBranches, changelogTypes};
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function assertStrings(key: string, value: unknown): asserts value is string[] {
  if (!Array.isArray(value) || !value.every((item) => typeof item === 'string' && item)) {
    throw new Error(`${key} must be an array of non-empty strings`);
  }
}

function assertCommitTypes(value: unknown): asserts value is CommitType[] {
  if (!Array.isArray(value) || !value.every((item) => isObject(item) && typeof item.type === 'string')) {
    throw new Error('changelogTypes must be an array of objects with a "type"');
  }
  for (const {type, scope: _scope, section: _section, effect, ...rest} of value as Record<string, unknown>[]) {
    // The preset ignores unknown keys, so e.g. the old `hidden: true` would silently do nothing.
    const name = JSON.stringify(type);
    const unknown = Object.keys(rest);
    if (unknown.length) {
      throw new Error(`unknown keys in the ${name} changelog type: ${unknown.join(', ')}`);
    }
    if (effect !== undefined && !['bump', 'changelog', 'hidden'].includes(effect as string)) {
      throw new Error(`the ${name} changelog type has an invalid effect: ${JSON.stringify(effect)}`);
    }
  }
}

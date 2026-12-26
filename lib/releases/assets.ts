import path from 'node:path';

import {formatTag} from '../versions/index.js';
import type {Workspace} from '../workspaces/index.js';
import type {AssetsInput, AssetsReport, MissingAssets, UploadInput} from './types.js';

/** A package with assets, at its current version. */
interface Declared {
  name: string;
  dir: string;
  tag: string;
  patterns: string[];
}

/** The declared assets that the tagged, current versions lack. */
export async function findMissingAssets({workspaces, tags, assets, host}: AssetsInput): Promise<MissingAssets[]> {
  const existing = new Set(tags);
  const missing: MissingAssets[] = [];
  for (const {name, tag, patterns} of listDeclared(workspaces, assets)) {
    if (!existing.has(tag)) {
      continue;
    }
    // A version without a release yet lacks all of them.
    const present = listComplete((await host.findAssets(tag)) ?? []);
    const unmatched = patterns.filter((pattern) => !isMatched(pattern, present));
    if (unmatched.length) {
      missing.push({name, tag, patterns: unmatched});
    }
  }
  return missing;
}

/** Uploads the declared files that releases lack, never replacing a complete one. */
export async function uploadMissingAssets(input: UploadInput): Promise<AssetsReport> {
  const {workspaces, assets, packageName} = input;
  const report: AssetsReport = {uploaded: [], failed: []};
  for (const declared of listDeclared(workspaces, assets, packageName)) {
    try {
      await uploadPackage(input, declared, report);
    } catch (err) {
      report.failed.push({name: declared.name, spec: declared.tag, reason: (err as Error).message});
    }
  }
  return report;
}

async function uploadPackage(input: UploadInput, declared: Declared, report: AssetsReport): Promise<void> {
  const {tags, host, files, history, dryRun} = input;
  const {name, dir, tag, patterns} = declared;
  const fail = (reason: string) => report.failed.push({name, spec: tag, reason});
  // Not skipped quietly: a checkout without tags would then upload nothing and pass.
  if (!tags.includes(tag)) {
    throw new Error('there is no such tag here; fetch the tags, or release the package first');
  }
  const assets = await host.findAssets(tag);
  if (!assets) {
    throw new Error('there is no GitHub release; run `github-release` first');
  }
  const present = listComplete(assets);
  const found = await Promise.all(patterns.map((pattern) => files.findFiles(pattern)));
  for (const [index, pattern] of patterns.entries()) {
    if (!found[index].length && !isMatched(pattern, present)) {
      fail(`no file matches ${pattern}`);
    }
  }
  const pending = [...new Set(found.flat())].filter((file) => !present.includes(path.basename(file)));
  if (!pending.length) {
    return;
  }
  if (new Set(pending.map((file) => path.basename(file))).size < pending.length) {
    throw new Error(`several files have the same name: ${pending.join(', ')}`);
  }
  if (await history.hasChangedSince(dir, tag)) {
    throw new Error(`the package has changed since ${tag}; build and upload from that tag`);
  }
  const leftovers = new Set(assets.filter((asset) => !asset.complete).map((asset) => asset.name));
  for (const file of pending) {
    try {
      host.checkAsset(file);
      if (!dryRun) {
        await host.uploadAsset(tag, file, {replace: leftovers.has(path.basename(file))});
      }
      report.uploaded.push({tag, file});
    } catch (err) {
      fail(`${file}: ${(err as Error).message}`);
    }
  }
}

/** The packages with assets, or `packageName` alone. */
function listDeclared(workspaces: Workspace[], assets: Record<string, string[]>, packageName?: string): Declared[] {
  const isAll = packageName === undefined;
  if (!isAll && !Object.hasOwn(assets, packageName)) {
    throw new Error(`No assets are declared for "${packageName}"`);
  }
  const names = new Set(workspaces.map(({name}) => name));
  // Alone, a package needs no word on the others: a newer config may list ones added since this checkout.
  const unknown = (isAll ? Object.keys(assets) : [packageName]).filter((name) => !names.has(name));
  if (unknown.length) {
    throw new Error(`assets: there is no package ${unknown.join(', ')}`);
  }
  return workspaces
    .filter(({name}) => (isAll ? Object.hasOwn(assets, name) : name === packageName))
    .map(({name, dir, version}) => ({
      name,
      dir,
      tag: formatTag(name, version),
      patterns: assets[name].map((pattern) => pattern.replaceAll('{version}', version)),
    }));
}

function listComplete(assets: {name: string; complete: boolean}[]): string[] {
  return assets.filter(({complete}) => complete).map(({name}) => name);
}

/** An asset has no directory, so only the file name part of a pattern applies to it. */
function isMatched(pattern: string, names: string[]): boolean {
  return names.some((name) => path.posix.matchesGlob(name, path.posix.basename(pattern)));
}

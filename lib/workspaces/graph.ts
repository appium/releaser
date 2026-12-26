import semver from 'semver';

import type {Workspace} from './manifests.js';

/** Local dependency name to the workspaces depending on it with a matching range. */
export function mapDependents(workspaces: Workspace[]): Map<string, string[]> {
  const versions = new Map(workspaces.map(({name, version}) => [name, version]));
  const dependents = new Map<string, string[]>();
  for (const {name, dependencies} of workspaces) {
    for (const [dependency, range] of dependencies) {
      const version = versions.get(dependency);
      if (version === undefined || !isLocalRange(range, version)) {
        continue;
      }
      dependents.set(dependency, [...(dependents.get(dependency) ?? []), name]);
    }
  }
  return dependents;
}

/** `names` plus all their transitive dependents. */
export function collectWithDependents(names: Iterable<string>, dependents: Map<string, string[]>): Set<string> {
  const result = new Set(names);
  // A Set iterates over entries added during the loop, so this walks the whole graph.
  for (const name of result) {
    for (const dependent of dependents.get(name) ?? []) {
      result.add(dependent);
    }
  }
  return result;
}

function isLocalRange(range: string, version: string): boolean {
  // Like npm, `*` links any local version; semver alone would leave out prereleases.
  return range === '*' || range === '' || /^(workspace|file|link):/.test(range) || semver.satisfies(version, range);
}

/** `items` ordered so that each one follows its dependencies among them; a cycle is entered where met. */
export function sortByDependencies<T extends {name: string}>(
  items: T[],
  getDependencies: (item: T) => Iterable<string>,
): T[] {
  const byName = new Map(items.map((item) => [item.name, item]));
  const visited = new Set<string>();
  const sorted: T[] = [];
  const visit = (item: T) => {
    if (visited.has(item.name)) {
      return;
    }
    visited.add(item.name);
    for (const name of getDependencies(item)) {
      const dependency = byName.get(name);
      if (dependency) {
        visit(dependency);
      }
    }
    sorted.push(item);
  };
  items.forEach(visit);
  return sorted;
}

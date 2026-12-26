import type {PlannedRelease} from '../planning/index.js';

/** Releases ordered so that each one follows its dependencies; a cycle is entered where met. */
export function sortByDependencies(releases: PlannedRelease[]): PlannedRelease[] {
  const byName = new Map(releases.map((release) => [release.name, release]));
  const visited = new Set<string>();
  const sorted: PlannedRelease[] = [];
  const visit = (release: PlannedRelease) => {
    if (visited.has(release.name)) {
      return;
    }
    visited.add(release.name);
    for (const dependency of release.dependencies) {
      visit(byName.get(dependency) as PlannedRelease);
    }
    sorted.push(release);
  };
  releases.forEach(visit);
  return sorted;
}

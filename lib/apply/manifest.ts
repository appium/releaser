// The order in which the collection to rewrite is looked up.
const FIELDS = ['dependencies', 'optionalDependencies', 'devDependencies', 'peerDependencies'] as const;

type Manifest = {version?: string} & Partial<Record<(typeof FIELDS)[number], Record<string, string>>>;

/**
 * The manifest with a new version and new ranges of the local dependencies in `versions`, serialized
 * like lerna does: same indent, dependencies sorted.
 */
export function updateManifest(text: string, version: string, versions: Map<string, string>): string {
  const manifest = JSON.parse(text) as Manifest;
  manifest.version = version;
  for (const [name, dependencyVersion] of versions) {
    const collection = FIELDS.map((field) => manifest[field]).find((entries) => entries && name in entries);
    if (collection) {
      collection[name] = updateRange(collection[name], dependencyVersion);
    }
  }
  for (const field of FIELDS) {
    const entries = manifest[field];
    if (entries) {
      manifest[field] = Object.fromEntries(Object.entries(entries).toSorted(([a], [b]) => (a < b ? -1 : 1)));
    }
  }
  const indent = /^[ \t]+/m.exec(text)?.[0] ?? '  ';
  return `${JSON.stringify(manifest, null, indent)}\n`;
}

/** The range lerna would write for a new version of a local dependency. */
function updateRange(range: string, version: string): string {
  if (/^(file|link):/.test(range)) {
    return range;
  }
  if (range.startsWith('workspace:')) {
    // `workspace:*`, `^` and `~` already follow the local version.
    return /^workspace:[*^~]?$/.test(range) ? range : range.replace(/^(workspace:[\^~]?).*/, `$1${version}`);
  }
  return `^${version}`;
}

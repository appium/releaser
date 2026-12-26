import path from 'node:path';

const DEPENDENCY_FIELDS = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'] as const;
// npm's naming rules, legacy capitals included; names end up in tags, git arguments and markdown.
const PACKAGE_NAME = /^(?:@[a-z\d._~-]+\/[a-z\d_~-]|[a-z\d~])[a-z\d._~-]*$/i;

/** The repository files as of one point in time. */
export interface FileSource {
  /** Repo-relative, `/` separated paths. */
  listFiles(): Promise<string[]>;
  readFile(file: string): Promise<string>;
}

export interface Workspace {
  name: string;
  /** Repo-relative, `/` separated. */
  dir: string;
  version: string;
  private: boolean;
  /** Dependencies a release follows, name to range; the first collection holding a name wins. */
  dependencies: Map<string, string>;
}

type Manifest = {
  name?: string;
  version?: string;
  private?: boolean;
  workspaces?: string[] | {packages?: string[]};
} & Partial<Record<(typeof DEPENDENCY_FIELDS)[number], Record<string, string>>>;

/** Workspaces declared by the root manifest, sorted by directory; without any, the public root package. */
export async function readWorkspaces(source: FileSource): Promise<Workspace[]> {
  const root = await readManifest(source, 'package.json');
  const declared = root.workspaces;
  const patterns = Array.isArray(declared) ? declared : (declared?.packages ?? []);
  if (!patterns.length) {
    // A private root is usually a container whose packages are listed elsewhere, e.g. in `lerna.json`.
    if (!root.name || !root.version || root.private) {
      throw new Error(
        'package.json declares no "workspaces", so the root package needs a "name" and a "version", and must not be private',
      );
    }
    return [createWorkspace('.', root.name, root.version, root)];
  }
  const files = await source.listFiles();
  const dirs = files
    .filter((file) => path.posix.basename(file) === 'package.json')
    .map((file) => path.posix.dirname(file))
    .filter((dir) => matchesWorkspace(dir, patterns))
    .toSorted();
  const workspaces = await Promise.all(dirs.map((dir) => readWorkspace(source, dir)));
  return workspaces.filter((workspace) => workspace !== undefined);
}

function matchesWorkspace(dir: string, patterns: string[]): boolean {
  const matches = (pattern: string) => path.posix.matchesGlob(dir, pattern.replace(/^\.\/|\/$/g, ''));
  return (
    patterns.some((pattern) => !pattern.startsWith('!') && matches(pattern)) &&
    !patterns.some((pattern) => pattern.startsWith('!') && matches(pattern.slice(1)))
  );
}

async function readManifest(source: FileSource, file: string): Promise<Manifest> {
  return JSON.parse(await source.readFile(file)) as Manifest;
}

async function readWorkspace(source: FileSource, dir: string): Promise<Workspace | undefined> {
  const manifest = await readManifest(source, `${dir}/package.json`);
  const {name, version, private: isPrivate = false} = manifest;
  if (!name || !version) {
    if (isPrivate) {
      return undefined;
    }
    throw new Error(`${dir}/package.json needs a "name" and a "version", or "private": true`);
  }
  return createWorkspace(dir, name, version, manifest);
}

function createWorkspace(dir: string, name: string, version: string, manifest: Manifest): Workspace {
  if (!PACKAGE_NAME.test(name)) {
    throw new Error(`${path.posix.join(dir, 'package.json')} has an invalid "name": ${JSON.stringify(name)}`);
  }
  const dependencies = new Map<string, string>();
  for (const field of DEPENDENCY_FIELDS) {
    for (const [dependency, range] of Object.entries(manifest[field] ?? {})) {
      // Like lerna: a plain peer range is a compatibility statement, not a link to follow.
      const isPlainPeer = field === 'peerDependencies' && !range.startsWith('workspace:');
      if (!isPlainPeer && !dependencies.has(dependency)) {
        dependencies.set(dependency, range);
      }
    }
  }
  return {name, dir, version, private: manifest.private ?? false, dependencies};
}

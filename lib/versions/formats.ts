import semver from 'semver';

/** Subject of the commit a release creates. */
export const RELEASE_SUBJECT = 'chore: publish';
const DEFAULT_TAG_FORMAT = '{name}@{version}';

/** The tag of a version; without a `format`, `name@version`, which also refers to it elsewhere. */
export function formatTag(name: string, version: string, format = DEFAULT_TAG_FORMAT): string {
  // Through functions, as a `$` in a value would otherwise be read as a pattern.
  return format.replace('{name}', () => name).replace('{version}', () => version);
}

/** Without `{name}`, several packages would get the same tags. */
export function assertTagFormat(packageCount: number, format = DEFAULT_TAG_FORMAT): void {
  if (packageCount > 1 && !format.includes('{name}')) {
    throw new Error(`tagFormat "${format}" needs "{name}" when there are several packages`);
  }
}

/** The package of a `name@version`. */
export function parseTagName(tag: string): string {
  return tag.slice(0, tag.lastIndexOf('@'));
}

/** The tag of the highest released version of `name` among `tags`. */
export function findLastTag(name: string, tags: string[], format?: string): string | undefined {
  // A format ends in `{version}`, so this is all that comes before it.
  const prefix = formatTag(name, '', format);
  const versions = tags
    .filter((tag) => tag.startsWith(prefix))
    .map((tag) => tag.slice(prefix.length))
    .filter((version) => semver.valid(version));
  return versions.length ? formatTag(name, semver.rsort(versions)[0], format) : undefined;
}

/** The message of the commit releasing `tags`, as lerna writes it. */
export function formatReleaseMessage(tags: string[]): string {
  return [RELEASE_SUBJECT, '', ...tags.map((tag) => ` - ${tag}`)].join('\n');
}

/** Package name to version, as listed in a release commit message. */
export function parseReleaseMessage(message: string): Map<string, string> {
  return new Map([...message.matchAll(/^ - (.+)@([^@\s]+)$/gm)].map(([, name, version]) => [name, version]));
}

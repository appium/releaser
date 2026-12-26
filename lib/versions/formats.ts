import semver from 'semver';

/** Subject of the commit a release creates. */
export const RELEASE_SUBJECT = 'chore: publish';

export function formatTag(name: string, version: string): string {
  return `${name}@${version}`;
}

/** The package of a `name@version` tag. */
export function parseTagName(tag: string): string {
  return tag.slice(0, tag.lastIndexOf('@'));
}

/** The tag of the highest released version of `name` among `tags`. */
export function findLastTag(name: string, tags: string[]): string | undefined {
  const prefix = formatTag(name, '');
  const versions = tags
    .filter((tag) => tag.startsWith(prefix))
    .map((tag) => tag.slice(prefix.length))
    .filter((version) => semver.valid(version));
  return versions.length ? formatTag(name, semver.rsort(versions)[0]) : undefined;
}

/** The message of the commit releasing `tags`, as lerna writes it. */
export function formatReleaseMessage(tags: string[]): string {
  return [RELEASE_SUBJECT, '', ...tags.map((tag) => ` - ${tag}`)].join('\n');
}

/** Package name to version, as listed in a release commit message. */
export function parseReleaseMessage(message: string): Map<string, string> {
  return new Map([...message.matchAll(/^ - (.+)@([^@\s]+)$/gm)].map(([, name, version]) => [name, version]));
}

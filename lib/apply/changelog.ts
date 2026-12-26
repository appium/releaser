const GUIDELINE = 'See [Conventional Commits](https://conventionalcommits.org) for commit guidelines.';
const HEADER = ['# Change Log', '', 'All notable changes to this project will be documented in this file.', GUIDELINE];
const BLANK_LINE = '\n\n';

/** `changelog` with `entry` on top, laid out as lerna does. */
export function prependEntry(changelog: string | undefined, entry: string, name: string): string {
  // No list item means the release is only due to a dependency.
  const section = entry.split('\n').some((line) => line.startsWith('*'))
    ? entry
    : [entry.trim(), `**Note:** Version bump only for package ${name}`, BLANK_LINE].join(BLANK_LINE);
  const text = changelog ?? '';
  const header = text.indexOf(GUIDELINE);
  const previous = header === -1 ? text : text.slice(header + GUIDELINE.length + BLANK_LINE.length);
  return `${[HEADER.join('\n'), section, previous].join(BLANK_LINE).trim()}\n`;
}

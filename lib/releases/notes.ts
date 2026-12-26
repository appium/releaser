// `##` or `#` headings, linked or not, as written by the various changelog presets.
const VERSION_HEADING = /^#{1,3} +(?:<small>)?\[?(\d+\.\d+\.\d+[^\]\s()<]*)/;

/** The section of `version`, heading included, as lerna puts it into a release; empty if there is none. */
export function extractNotes(changelog: string, version: string): string {
  const lines = changelog.split('\n');
  const start = lines.findIndex((line) => VERSION_HEADING.exec(line)?.[1] === version);
  if (start === -1) {
    return '';
  }
  const length = lines.slice(start + 1).findIndex((line) => VERSION_HEADING.test(line));
  const section = lines.slice(start, length === -1 ? undefined : start + 1 + length);
  return `${section.join('\n').trim()}\n`;
}

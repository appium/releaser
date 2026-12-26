import type {Plan, PlannedRelease} from '../planning/index.js';

const NOTHING = 'No packages would be released: no releasable changes since the last release.';

/** A plan as console text. */
export function renderText({releases, skipped}: Plan): string {
  const lines = releases.map(
    (release) =>
      ` - ${release.name}: ${release.from} => ${release.to}${describePrivacy(release)} (${describeReason(release)})`,
  );
  return [
    ...(releases.length ? ['Packages to release:', ...lines] : [NOTHING]),
    ...skipped.map(({name, reason}) => `Skipped ${name}: ${reason}`),
  ].join('\n');
}

/** A summary for pull requests, e.g. `$GITHUB_STEP_SUMMARY`. */
export function renderMarkdown({releases, skipped}: Plan): string {
  const lines = ['## Release preview', ''];
  if (releases.length) {
    lines.push('| Package | Version | Why |', '|---|---|---|');
    for (const release of releases) {
      const {name, from, to} = release;
      lines.push(`| \`${name}\`${describePrivacy(release)} | ${from} → **${to}** | ${describeReason(release)} |`);
    }
    // Commit subjects are untrusted, so they are only shown fenced.
    const commits = releases.filter((release) => release.commits.length);
    if (commits.length) {
      lines.push('', '<details><summary>Commits</summary>', '', '```');
      for (const release of commits) {
        lines.push(`${release.name}:`, ...release.commits.map((subject) => `- ${stripControls(subject)}`));
      }
      lines.push('```', '', '</details>');
    }
  } else {
    lines.push(`_${NOTHING}_`);
  }
  for (const {name, reason} of skipped) {
    lines.push('', `Skipped \`${name}\`: ${reason}.`);
  }
  return lines.join('\n');
}

/** A lone carriage return ends a line in markdown, which would break out of the code fence. */
function stripControls(text: string): string {
  return text.replace(/\p{Cc}/gu, ' ');
}

function describePrivacy(release: PlannedRelease): string {
  return release.private ? ' (private, not published to npm)' : '';
}

function describeReason({level, lastTag, changed, dependencies, commits}: PlannedRelease): string {
  const reasons = [];
  if (!lastTag) {
    reasons.push('never released');
  } else if (changed) {
    reasons.push(`${level}: ${commits.length} commit${commits.length === 1 ? '' : 's'}`);
  }
  if (dependencies.length) {
    reasons.push(`depends on ${dependencies.join(', ')}`);
  }
  return reasons.join('; ') || 'graduation';
}

import semver from 'semver';

export type BumpLevel = 'major' | 'minor' | 'patch';

/** A commit type, as `conventional-changelog-conventionalcommits` takes it. */
export interface CommitType {
  type: string;
  scope?: string;
  section?: string;
  /** `bump` (default) counts for the version, `changelog` is only listed, `hidden` is neither. */
  effect?: 'bump' | 'changelog' | 'hidden';
}

/** The version following `current`; `preid` makes it a prerelease, so leave it unset to graduate. */
export function incrementVersion(current: string, level: BumpLevel, preid?: string): string {
  const isZeroMajor = semver.major(current) === 0;
  const next = preid
    ? semver.inc(current, coversLevel(current, level) ? 'prerelease' : `pre${level}`, preid)
    : semver.inc(current, isZeroMajor && level === 'major' ? 'minor' : level);
  if (!next) {
    throw new Error(`Cannot bump version ${current}`);
  }
  return next;
}

/** The id of a prerelease version, e.g. `beta`; unset for a stable one. */
export function getPrereleaseId(version: string): string | undefined {
  return semver.prerelease(version)?.[0]?.toString();
}

/** Whether `current` is already a prerelease of at least this level. */
function coversLevel(current: string, level: BumpLevel): boolean {
  if (!semver.prerelease(current)) {
    return false;
  }
  switch (level) {
    case 'major':
      return semver.minor(current) === 0 && semver.patch(current) === 0;
    case 'minor':
      return semver.patch(current) === 0;
    default:
      return true;
  }
}

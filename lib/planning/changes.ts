import {RELEASE_SUBJECT} from '../versions/index.js';
import type {HistoryQuery, PlanRules, ReleaseHistory} from './types.js';

/** `skipped` means changed, but only by commits that do not warrant a release. */
export type Change = 'changed' | 'unchanged' | 'skipped';

export async function detectChange(
  history: ReleaseHistory,
  {ignoreChanges: ignore, skipIfOnlyCommits}: PlanRules,
  {dir, since}: HistoryQuery,
): Promise<Change> {
  const files = await history.listChangedFiles({dir, since, ignore});
  if (!files.length) {
    return 'unchanged';
  }
  if (!since) {
    return 'changed';
  }
  const subjects = await history.listCommitSubjects({dir, since, ignore});
  // A release commit may touch packages it does not release, e.g. by syncing manifest fields.
  const own = subjects.filter((subject) => subject !== RELEASE_SUBJECT);
  if (subjects.length && !own.length) {
    return 'unchanged';
  }
  const isSkippable = (subject: string) => skipIfOnlyCommits.some((prefix) => subject.startsWith(prefix));
  return own.length && own.every(isSkippable) ? 'skipped' : 'changed';
}

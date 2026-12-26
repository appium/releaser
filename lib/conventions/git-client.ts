import {ConventionalGitClient} from '@conventional-changelog/git-client';

/** Signature output, as with `log.showSignature`, would be parsed as the commit header. */
export class UnsignedLogGitClient extends ConventionalGitClient {
  override execStream(...args: Parameters<ConventionalGitClient['execStream']>) {
    return super.execStream('-c', 'log.showSignature=false', ...args);
  }
}

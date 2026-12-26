# Publishing

`release` runs `version` (see [Versioning](versioning.md)), `github-release` and `publish` in that order. The last
two look at the current version of each package at `HEAD`, so running them again picks up what an earlier run left
out.

A job that is run again checks out the commit from before its own release. If the remote branch is only ahead by
release commits, `release` fast-forwards to them and carries on. If it has other new commits, nothing happens: their
run takes over.

## GitHub releases

`github-release` creates a release for each `name@version` tag that has none on the `origin` repository, private
packages included, with that version's `CHANGELOG.md` section as its notes. It needs the
[`gh`](https://cli.github.com) CLI and a `GH_TOKEN`. Only current versions are looked at.

## npm

`publish` runs `npm publish` for each public package whose version npm lacks, dependencies first. Authentication
and provenance are npm's, e.g. trusted publishing. As with `lerna`, a package without a license file gets the root
one for the time of publishing.

`--tag <name>` sets the dist-tag, which prereleases need; a prerelease without one is not published. If prereleases
are among the versions to publish, only they get the tag, so that stable ones still reach `latest`. Otherwise all
get it, as for a maintenance release. It must not read as a version range, such as `v1`.

- A package is not published if it has changed since the tag of its version, and is left out if it has no tag yet.
  Commits matching `skipIfOnlyCommits` do not count as a change: they never cause a release, so the package would
  stay unpublished.
- If a package fails, its dependents are not published, the others are, and the exit code is 1.
- A version that npm has accepted but not served yet is waited for, for up to 10 minutes. Only its dependents wait.
- A rejection by Sigstore's transparency log is retried.

## GitHub Actions

The commands add JSON lists to the step outputs:

| Output | Written by | Content |
|---|---|---|
| `packages` | `plan --json` | Names of the packages a release would publish |
| `versioned` | `version`, `release` | Tags of the new versions |
| `released` | `github-release`, `release` | Tags of the created GitHub releases |
| `published` | `publish`, `release` | `name@version` of the published packages |

`plan --json` also lists `pendingPublish`, the versions of `HEAD` that npm still lacks.

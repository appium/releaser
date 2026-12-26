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

## Release assets

The config declares the files that releases should carry, by package name, as globs from the repository root.
`{version}` stands for the version of the package:

```json
"assets": {
  "my-server": ["packages/server/apks/server-v{version}.apk", "packages/server/apks/server-test.apk"]
}
```

A release is missing assets if a pattern matches none of its asset names, so only the file name part of a pattern
counts there. A glob is satisfied by any one match: to notice a partial upload, list each file that must be there.

Building them is up to the workflow. `plan --json` lists the releases to build for, on every run, so that a failed
build or upload is retried by the next one. Check out the tag, build, then run
`upload-assets --package <name>`:

- Each matching file that the release lacks is uploaded. Nothing is overwritten, except an empty asset left by a
  failed upload.
- Nothing is uploaded if the package has changed since the tag, by the rules of `publish`. Only commits are looked
  at, so build from a clean checkout.
- A missing tag, release or file is an error. Other files are still uploaded, and the exit code is 1.
- Only current versions are looked at. Without `--package`, all declared packages are.
- GitHub renames assets with characters such as spaces, which then never match; keep file names plain.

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

The commands add JSON values to the step outputs:

| Output | Written by | Content |
|---|---|---|
| `packages` | `plan --json` | Names of the packages a release would publish |
| `versioned` | `version`, `release` | Tags of the new versions |
| `released` | `github-release`, `release` | Tags of the created GitHub releases |
| `published` | `publish`, `release` | `name@version` of the published packages |
| `assets` | `plan --json` | Tag by package name, for the releases lacking declared assets |

`plan --json` also lists `pendingPublish`, the versions of `HEAD` that npm still lacks, and `missingAssets`.

A job building assets can check out the tag of its package, after a `plan` job that runs once `release` is done:

```yaml
build-server:
  needs: plan
  if: ${{ fromJSON(needs.plan.outputs.assets)['my-server'] }}
  runs-on: ubuntu-latest
  steps:
    - uses: actions/checkout@v7
      with:
        ref: ${{ fromJSON(needs.plan.outputs.assets)['my-server'] }}
```

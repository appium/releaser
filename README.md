# @appium/releaser

Versions and releases the packages of Appium monorepos from [conventional commits](https://conventionalcommits.org).

> Work in progress: release assets (e.g. APKs attached to a GitHub release) are not implemented yet.

## Usage

```bash
npx @appium/releaser plan             # what a release of HEAD would publish
npx @appium/releaser plan --markdown  # pull request summary
npx @appium/releaser plan --json
npx @appium/releaser release --dry-run  # write the release files, commit and publish nothing
npx @appium/releaser release            # version, create GitHub releases, publish to npm
npx @appium/releaser version            # only commit, tag and push
npx @appium/releaser github-release     # only create missing GitHub releases
npx @appium/releaser publish            # only publish what npm lacks
npx @appium/releaser migrate            # bring an outdated config file up to date
```

`--preid <id>` plans prereleases, `--graduate` turns existing prereleases into stable releases.
`--tag <name>` sets the npm dist-tag, which prereleases need. Run `npx @appium/releaser --help` for all options.
The clone needs the full history and tags, and Git 2.36+.

A package is released if its files changed since its own last `name@version` tag, or if a local dependency of it is
released. A `peerDependencies` entry counts only with the `workspace:` protocol. The bump level comes from the
commits touching the package.

Planning fails if the tag of a current version exists but is not in the history, as after a rebase. Otherwise
packages would be released again. It also fails if a planned version is already tagged, e.g.
in a checkout that is behind, or not higher than the current one, as with a `--preid` sorting below it.

## Versioning

`version` writes the new versions, `^` ranges of the released local dependencies, `CHANGELOG.md` files and
`package-lock.json`, commits them as `chore: publish`, adds annotated `name@version` tags and pushes all of it
to `origin` atomically.

- The working tree must have no changes to tracked files, and no untracked `CHANGELOG.md` of a released package.
- If `origin` has moved, nothing is released and the exit code is 0; the run for the new head takes over.
- A failure undoes the commit, the tags and the changes to tracked files, so the command can be run again.
- `preversion`, `version` and `postversion` scripts of the root and of released packages run as with `lerna`.
  Each runs alone, without the `pre`/`post` chaining of `npm run`. Files they `git add` are committed.
- `--dry-run` works on any commit and leaves the written files for inspection.

## Publishing

Both commands look at the current version of each package at `HEAD`, so running them again picks up what an earlier
run left out. `release` runs `version`, `github-release` and `publish` in that order.

- `github-release` creates a release for each `name@version` tag that has none on the `origin` repository, private
  packages included, with that version's `CHANGELOG.md` section as its notes. It needs the
  [`gh`](https://cli.github.com) CLI and a `GH_TOKEN`.
- `publish` runs `npm publish` for each public package whose version npm lacks, dependencies first. Authentication
  and provenance are npm's, e.g. trusted publishing.
- A package is not published if it has changed since the tag of its version, and is left out if it has no tag yet.
- If a package fails, its dependents are not published, the others are, and the exit code is 1.
- A version that npm has accepted but not served yet is waited for, for up to 10 minutes. A rejection by Sigstore's
  transparency log is retried.

In GitHub Actions, the commands add JSON lists to the step outputs:

| Output | Written by | Content |
|---|---|---|
| `packages` | `plan --json` | Names of the packages a release would publish |
| `versioned` | `version`, `release` | Tags of the new versions |
| `released` | `github-release`, `release` | Tags of the created GitHub releases |
| `published` | `publish`, `release` | `name@version` of the published packages |

`plan --json` also lists `pendingPublish`, the versions of `HEAD` that npm still lacks.

## Configuration

`releaser.config.json` in the repository root. The file and every key but `schemaRev` are optional.

```json
{
  "$schema": "./node_modules/@appium/releaser/schema/releaser.config.schema.json",
  "schemaRev": 1,
  "allowBranches": ["main"],
  "ignoreChanges": ["**/test/**", "**/*.md"],
  "skipIfOnlyCommits": ["chore(deps-dev)"],
  "changelogTypes": [
    {"type": "feat", "section": "Features"},
    {"type": "chore", "scope": "deps-dev", "effect": "hidden"}
  ]
}
```

| Key | Meaning |
|---|---|
| `schemaRev` | Revision of the config format |
| `allowBranches` | Globs of branches `version` may release from; any branch if unset |
| `ignoreChanges` | Globs of files that do not make a package "changed". A glob without `/` matches by basename |
| `skipIfOnlyCommits` | A package whose commits all start with one of these is not released on its own |
| `changelogTypes` | `types` of [`conventional-changelog-conventionalcommits`](https://www.npmjs.com/package/conventional-changelog-conventionalcommits) |

The file is checked against [the schema](schema/releaser.config.schema.json) on every run. A file of an older
`schemaRev` still works: it is migrated in memory, with a warning. `migrate` rewrites it (`--dry-run` only prints
the result).

## Development

See [AGENTS.md](AGENTS.md).

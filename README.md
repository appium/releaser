# @appium/releaser

Versions and releases the packages of Appium monorepos from [conventional commits](https://conventionalcommits.org).

> Work in progress: `plan`, `version` and `migrate` exist. Publishing to npm and GitHub releases are not implemented yet.

## Usage

```bash
npx @appium/releaser plan             # what a release of HEAD would publish
npx @appium/releaser plan --markdown  # pull request summary
npx @appium/releaser plan --json
npx @appium/releaser version --dry-run  # write the release files, commit nothing
npx @appium/releaser version            # release: commit, tag and push
npx @appium/releaser migrate            # bring an outdated config file up to date
```

`--preid <id>` plans prereleases, `--graduate` turns existing prereleases into stable releases.
Run `npx @appium/releaser --help` for all options. The clone needs the full history and tags, and Git 2.36+.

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

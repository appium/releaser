# Versioning

## What gets released

A package is released if its files changed since its own last release tag, or if a local dependency of it is
released. A `peerDependencies` entry counts only with the `workspace:` protocol. The bump level comes from the
commits touching the package.

Release tags are `name@version`, or as [`tagFormat`](configuration.md) says. Without `workspaces` in `package.json`,
the root package is the only one; it must not be private. A repository that used other tags either sets `tagFormat`
to match them, or needs a tag of the new format on the commit of its latest release before the first run.

`--preid <id>` plans prereleases, `--graduate` turns existing prereleases into stable releases.

`plan` shows the result without writing anything; `--markdown` formats it for a pull request summary, `--json` for
scripts.

Planning fails if:

- The tag of a current version exists but is not in the history, as after a rebase. Otherwise packages would be
  released again.
- A planned version is already tagged, e.g. in a checkout that is behind.
- A planned version is not higher than the current one, as with a `--preid` sorting below it.

## The `version` command

It writes the new versions, `^` ranges of the released local dependencies, `CHANGELOG.md` files and
`package-lock.json`, commits them as `chore: publish`, adds annotated release tags and pushes all of it
to `origin` atomically.

- The working tree must have no changes to tracked files, and no untracked `CHANGELOG.md` of a released package.
- If `origin` has moved, nothing is released and the exit code is 0; the run for the new head takes over.
- A failure undoes the commit, the tags and the changes to tracked files, so the command can be run again.
- `preversion`, `version` and `postversion` scripts of the root and of released packages run as with `lerna`.
  Each runs alone, without the `pre`/`post` chaining of `npm run`. Files they `git add` are committed.
- `--dry-run` works on any commit and leaves the written files for inspection.

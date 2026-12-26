# @appium/releaser

Versions and releases the packages of Appium monorepos from [conventional commits](https://conventionalcommits.org).

> Work in progress: only `plan` exists. It writes nothing.

## Usage

```bash
npx @appium/releaser plan             # what a release of HEAD would publish
npx @appium/releaser plan --markdown  # pull request summary
npx @appium/releaser plan --json
```

`--preid <id>` plans prereleases, `--graduate` turns existing prereleases into stable releases.
Run `npx @appium/releaser --help` for all options. The clone needs the full history and tags, and Git 2.36+.

A package is released if its files changed since its own last `name@version` tag, or if a local dependency of it is
released. A `peerDependencies` entry counts only with the `workspace:` protocol. The bump level comes from the
commits touching the package.

Planning fails if the tag of a current version exists but is not in the history, as after a rebase. Otherwise
packages would be released again. It also fails if a planned version is already tagged, e.g.
in a checkout that is behind, or not higher than the current one, as with a `--preid` sorting below it.

## Configuration

`releaser.config.json` in the repository root; every key is optional.

```json
{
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
| `ignoreChanges` | Globs of files that do not make a package "changed". A glob without `/` matches by basename |
| `skipIfOnlyCommits` | A package whose commits all start with one of these is not released on its own |
| `changelogTypes` | `types` of [`conventional-changelog-conventionalcommits`](https://www.npmjs.com/package/conventional-changelog-conventionalcommits) |

## Development

See [AGENTS.md](AGENTS.md).

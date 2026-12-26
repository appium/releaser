# Configuration

`releaser.config.json` in the repository root, or the file given with `--config`. The file and every key but
`schemaRev` are optional.

```json
{
  "$schema": "./node_modules/@appium/releaser/schema/releaser.config.schema.json",
  "schemaRev": 1,
  "allowBranches": ["main"],
  "ignoreChanges": ["**/test/**", "**/*.md"],
  "skipIfOnlyCommits": ["chore(deps-dev)"],
  "assets": {"my-server": ["packages/server/apks/server-v{version}.apk"]},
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
| `assets` | Files the GitHub release of each package should carry, see [Release assets](publishing.md#release-assets) |
| `changelogTypes` | `types` of [`conventional-changelog-conventionalcommits`](https://www.npmjs.com/package/conventional-changelog-conventionalcommits) |
| `tagFormat` | Name of the release tags, `{name}@{version}` if unset. It ends in `{version}`; `{name}` may be left out with one package only, e.g. `v{version}` |

The file is checked against [the schema](../schema/releaser.config.schema.json) on every run. A file of an older
`schemaRev` still works: it is migrated in memory, with a warning. `migrate` rewrites it (`--dry-run` only prints
the result).

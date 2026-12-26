# @appium/releaser

Versions and releases the packages of Appium monorepos from [conventional commits](https://conventionalcommits.org).

> Work in progress: release assets (e.g. APKs attached to a GitHub release) are not implemented yet.

## Usage

```bash
npx @appium/releaser plan               # what a release of HEAD would publish
npx @appium/releaser release --dry-run  # write the release files, commit and publish nothing
npx @appium/releaser release            # version, create GitHub releases, publish to npm
```

`npx @appium/releaser --help` lists all commands and options.

Releasing needs Node 24.15+, Git 2.36+, a clone with the full history and tags, and the [`gh`](https://cli.github.com)
CLI with a `GH_TOKEN`.

A minimal `releaser.config.json` in the repository root (the file is optional):

```json
{
  "$schema": "./node_modules/@appium/releaser/schema/releaser.config.schema.json",
  "schemaRev": 1,
  "allowBranches": ["main"]
}
```

## Documentation

- [Versioning](docs/versioning.md): which packages are released, to what version, and what gets committed
- [Publishing](docs/publishing.md): GitHub releases, npm, rerunning after a failure, GitHub Actions outputs
- [Configuration](docs/configuration.md): all settings and the config format

## Development

See [AGENTS.md](AGENTS.md).

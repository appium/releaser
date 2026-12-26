// The library setup of @appium/semantic-release-config, which still pins semantic-release 25.
// Unlike it, commits are analyzed with `conventionalcommits`, which understands `feat!:`.
const TYPES = [
  {type: 'feat', section: 'Features'},
  {type: 'fix', section: 'Bug Fixes'},
  {type: 'perf', section: 'Performance Improvements'},
  {type: 'revert', section: 'Reverts'},
  {type: 'chore', section: 'Miscellaneous Chores'},
  {type: 'refactor', section: 'Code Refactoring'},
  {type: 'docs', section: 'Documentation', effect: 'hidden'},
  {type: 'style', section: 'Styles', effect: 'hidden'},
  {type: 'test', section: 'Tests', effect: 'hidden'},
  {type: 'build', section: 'Build System', effect: 'hidden'},
  {type: 'ci', section: 'Continuous Integration', effect: 'hidden'},
];

export default {
  plugins: [
    [
      '@semantic-release/commit-analyzer',
      {
        preset: 'conventionalcommits',
        releaseRules: [
          {breaking: true, release: 'major'},
          {type: 'chore', release: 'patch'},
        ],
      },
    ],
    ['@semantic-release/release-notes-generator', {preset: 'conventionalcommits', presetConfig: {types: TYPES}}],
    ['@semantic-release/changelog', {changelogFile: 'CHANGELOG.md'}],
    '@semantic-release/npm',
    [
      '@semantic-release/git',
      {
        assets: ['package.json', 'CHANGELOG.md'],
        message: 'chore(release): ${nextRelease.version} [skip ci]\n\n${nextRelease.notes}',
      },
    ],
    '@semantic-release/github',
  ],
};

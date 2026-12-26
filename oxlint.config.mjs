import appiumConfig, {defineConfig, ignorePatterns} from '@appium/oxc-config/oxlint';

export default defineConfig({
  extends: [appiumConfig],
  ignorePatterns: [...ignorePatterns],
  overrides: [
    {
      // Domains are used through their index only, so that their internals stay replaceable
      files: ['lib/**'],
      rules: {
        'no-restricted-imports': [
          'error',
          {
            patterns: [
              {
                group: ['../*/*', '!../*/index.js', './*/*', '!./*/index.js'],
                message: 'Import from the index of the domain, not from its internals',
              },
            ],
          },
        ],
      },
    },
    {
      // CLI tooling: stdout/stderr is its interface.
      files: ['lib/cli/**', 'scripts/**'],
      rules: {'no-console': 'off'},
    },
  ],
});

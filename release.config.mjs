import releaseConfig from '@appium/semantic-release-config';

// The preset 10 that releaser depends on hides types with `effect`, not `hidden`.
const HIDDEN = {effect: 'hidden'};

export default releaseConfig({
  releaseNotesTypeOverrides: {docs: HIDDEN, style: HIDDEN, test: HIDDEN, build: HIDDEN, ci: HIDDEN},
});

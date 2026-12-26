import assert from 'node:assert/strict';
import {describe, it} from 'node:test';

import {renderMarkdown} from '../../lib/report/index.js';

describe('report', function () {
  it('should keep commit subjects inside the code fence', function () {
    const release = {name: 'a', dir: 'packages/a', private: false, from: '1.0.0', to: '1.0.1', tag: 'a@1.0.1'};
    const commits = ['fix: y\r```\r@someone'];
    const markdown = renderMarkdown({
      releases: [{...release, level: 'patch', changed: true, dependencies: [], commits}],
      skipped: [],
    });
    assert.ok(!markdown.includes('\r'));
    assert.ok(markdown.includes('- fix: y ``` @someone'));
  });
});

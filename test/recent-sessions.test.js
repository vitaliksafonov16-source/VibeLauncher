'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { AppPaths } = require('../src/main/AppPaths');
const { RecentSessionsManager } = require('../src/main/RecentSessionsManager');

test('keeps only safe public metadata for the most recent accounts', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vibe-recent-'));
  const paths = new AppPaths(root, root);
  paths.ensureBase();
  const manager = new RecentSessionsManager({ paths });
  try {
    assert.equal(manager.record({
      id: 'microsoft:uuid',
      username: 'PlayerOne',
      uuid: 'uuid',
      provider: 'microsoft',
      accessToken: 'must-not-persist',
      password: 'must-not-persist',
    }), true);
    const text = fs.readFileSync(paths.recentSessionsFile(), 'utf8');
    assert.equal(text.includes('must-not-persist'), false);
    assert.deepEqual(Object.keys(manager.list()[0]).sort(), ['id', 'lastLoginAt', 'provider', 'username', 'uuid']);
    assert.equal(manager.list()[0].username, 'PlayerOne');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

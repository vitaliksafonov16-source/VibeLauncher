'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { AppPaths } = require('../src/main/AppPaths');
const { BearPassVault } = require('../src/main/BearPassVault');

test('stores secure BearPass entries without leaking plaintext passwords', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vibe-bearpass-'));
  const paths = new AppPaths(root, root);
  paths.ensureBase();
  const logger = { warn() {} };
  const vault = new BearPassVault({ paths, logger });

  try {
    const result = await vault.store({
      username: 'PlayerOne',
      password: 'super-secret-password',
      nickname: 'PlayerOne',
      provider: 'vibelauncher',
    });

    assert.equal(result.username, 'PlayerOne');
    const raw = fs.readFileSync(vault.vaultFile, 'utf8');
    assert.equal(raw.includes('super-secret-password'), false);
    const entries = vault.list();
    assert.equal(entries.length, 1);
    assert.equal(entries[0].username, 'PlayerOne');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { AppPaths } = require('../src/main/AppPaths');
const { Logger } = require('../src/main/Logger');
const { Database } = require('../src/main/Database');
const { AccountManager } = require('../src/main/AccountManager');
const { offlineUuid } = require('../src/main/Util');

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vibe-account-'));
  const paths = new AppPaths(root, root);
  paths.ensureBase();
  const logger = new Logger(paths.logFile());
  const db = new Database(paths.databaseFile, logger);
  const accounts = new AccountManager({ db, paths, logger });
  return { root, paths, db, accounts, cleanup: () => { db.close(); fs.rmSync(root, { recursive: true, force: true }); } };
}

test('registers, hashes, prevents duplicates and restores a session', async () => {
  const f = fixture();
  try {
    const user = await f.accounts.register({ username: 'Alice', password: 'secret123' });
    assert.equal(user.username, 'Alice');
    assert.equal(user.licensed, false);
    assert.ok(f.paths.sessionFile && fs.existsSync(f.paths.sessionFile()));

    const row = f.db.get('SELECT username, password_hash FROM users WHERE username = ?', 'Alice');
    assert.equal(row.username, 'Alice');
    assert.match(row.password_hash, /^scrypt\$/);
    assert.ok(!row.password_hash.includes('secret123'));

    await assert.rejects(
      () => f.accounts.register({ username: 'alice', password: 'other123' }),
      /занят/i,
    );
    await assert.rejects(
      () => f.accounts.login({ username: 'Alice', password: 'wrong' }),
      /Неверный логин или пароль/i,
    );

    const loggedIn = await f.accounts.login({ username: 'alice', password: 'secret123' });
    assert.equal(loggedIn.username, 'Alice');

    const restored = await f.accounts.restore();
    assert.equal(restored.username, 'Alice');
    await f.accounts.logout();
    assert.equal(f.accounts.getActiveUser(), null);
    assert.equal(await f.accounts.restore(), null);
  } finally {
    f.cleanup();
  }
});

test('supports several local accounts and validation', async () => {
  const f = fixture();
  try {
    await f.accounts.register({ username: 'Alice', password: 'secret123' });
    const bob = await f.accounts.register({ username: 'Bob_2', password: 'secret456' });
    assert.equal(bob.username, 'Bob_2');
    assert.equal(f.accounts.listUsers().length, 2);
    await assert.rejects(() => f.accounts.register({ username: 'a', password: 'secret123' }), /3 до 16/);
    await assert.rejects(() => f.accounts.register({ username: 'bad name', password: 'secret123' }), /латинские/);
    await assert.rejects(() => f.accounts.register({ username: 'ValidName', password: '123' }), /минимум 6/);
  } finally {
    f.cleanup();
  }
});

test('offline UUID is deterministic and has version 3', () => {
  const first = offlineUuid('AlphaTester');
  const second = offlineUuid('AlphaTester');
  assert.equal(first, second);
  assert.match(first, /^[0-9a-f]{8}-[0-9a-f]{4}-3[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { AppPaths } = require('../src/main/AppPaths');
const { Logger } = require('../src/main/Logger');
const { Database } = require('../src/main/Database');
const { SettingsManager } = require('../src/main/SettingsManager');

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vibe-settings-'));
  const paths = new AppPaths(root, root);
  paths.ensureBase();
  const logger = new Logger(paths.logFile());
  const db = new Database(paths.databaseFile, logger);
  const settings = new SettingsManager({ db, paths, logger });
  return { root, paths, db, settings, cleanup: () => { db.close(); fs.rmSync(root, { recursive: true, force: true }); } };
}

test('persists settings in SQLite and config.json', () => {
  const f = fixture();
  try {
    const loaded = f.settings.load();
    assert.equal(loaded.memoryMb, 4096);
    assert.equal(loaded.gameDir, f.root);

    const saved = f.settings.save({ memoryMb: 6144, autoJava: false, javaPath: process.execPath });
    assert.equal(saved.memoryMb, 6144);
    assert.equal(saved.autoJava, false);
    assert.equal(saved.javaPath, process.execPath);

    const second = new SettingsManager({ db: f.db, paths: f.paths, logger: f.settings.logger });
    const reloaded = second.load();
    assert.equal(reloaded.memoryMb, 6144);
    assert.equal(reloaded.gameDir, f.root);

    const file = JSON.parse(fs.readFileSync(f.paths.settingsFile(), 'utf8'));
    assert.equal(file.memoryMb, 6144);
    const row = f.db.get('SELECT value FROM settings WHERE key = ?', 'settings');
    assert.equal(JSON.parse(row.value).memoryMb, 6144);
  } finally {
    f.cleanup();
  }
});

test('rejects impossible memory values and missing Java paths', () => {
  const f = fixture();
  try {
    f.settings.load();
    assert.throws(() => f.settings.save({ memoryMb: 128 }), /512/);
    assert.throws(() => f.settings.save({ memoryMb: 999999 }), /32768/);
    assert.throws(() => f.settings.save({ javaPath: 'C:\\definitely\\missing\\java.exe' }), /не найден/i);
    assert.throws(() => f.settings.save({ autoJava: false, javaPath: '' }), /Выберите java.exe/i);
  } finally {
    f.cleanup();
  }
});

test('repairs a broken runtime without resetting personalization', () => {
  const f = fixture();
  try {
    f.settings.load();
    const brokenDir = path.join(f.root, 'not-a-directory');
    fs.writeFileSync(brokenDir, 'file blocks mkdir');
    const stored = {
      theme: 'ocean',
      accent: '#12abef',
      glassMode: 'frosted',
      memoryMb: 8192,
      gameDir: brokenDir,
      javaPath: path.join(f.root, 'missing-java.exe'),
      autoJava: true,
      onboardingDone: true,
      updatedAt: new Date().toISOString(),
    };
    f.paths.writeSettings(stored);
    f.db.run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', 'settings', JSON.stringify(stored));

    const reloaded = new SettingsManager({ db: f.db, paths: f.paths, logger: f.settings.logger }).load();
    assert.equal(reloaded.theme, 'ocean');
    assert.equal(reloaded.accent, '#12abef');
    assert.equal(reloaded.glassMode, 'frosted');
    assert.equal(reloaded.memoryMb, 8192);
    assert.equal(reloaded.onboardingDone, true);
    assert.equal(reloaded.gameDir, f.root);
    assert.equal(reloaded.javaPath, '');
  } finally {
    f.cleanup();
  }
});

test('prefers the freshest settings copy after a partial write', () => {
  const f = fixture();
  try {
    f.settings.load();
    const older = { theme: 'ocean', accent: '', gameDir: f.root, updatedAt: '2020-01-01T00:00:00.000Z' };
    const newer = { theme: 'sakura', accent: '#ff66aa', gameDir: f.root, updatedAt: '2030-01-01T00:00:00.000Z' };
    f.paths.writeSettings(older);
    f.db.run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', 'settings', JSON.stringify(newer));

    const reloaded = new SettingsManager({ db: f.db, paths: f.paths, logger: f.settings.logger }).load();
    assert.equal(reloaded.theme, 'sakura');
    assert.equal(reloaded.accent, '#ff66aa');
  } finally {
    f.cleanup();
  }
});

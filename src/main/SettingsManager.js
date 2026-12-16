'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { ensureDir } = require('./Util');

const DEFAULTS = {
  gameDir: '',
  memoryMb: 4096,
  javaPath: '',
  autoJava: true,
  autoDownloadJava: true,
  lastVersionId: '',
  closeLauncherOnGameStart: false,
  theme: 'vibe',
  accent: '',
  glass: true,
  glassMode: 'soft',
  reduceMotion: false,
  panorama: '',
  onboardingDone: false,
  compactMode: false,
  updateRepo: 'vitaliksafonov16-source/VibeLauncher',
};

const THEMES = new Set(['vibe', 'amethyst', 'ocean', 'ember', 'sakura', 'mono']);

class SettingsError extends Error {
  constructor(message) {
    super(message);
    this.name = 'SettingsError';
  }
}

function writableDirectory(candidate, fallback) {
  for (const value of [candidate, fallback]) {
    const dir = path.resolve(String(value || '').trim() || fallback);
    try {
      ensureDir(dir);
      fs.accessSync(dir, fs.constants.W_OK);
      return dir;
    } catch {}
  }
  return path.resolve(fallback);
}

function parseStored(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  return raw;
}

function freshness(value) {
  const time = Date.parse(value?.updatedAt || '');
  return Number.isFinite(time) ? time : 0;
}

class SettingsManager {
  constructor({ db, paths, logger }) {
    this.db = db;
    this.paths = paths;
    this.logger = logger;
    this.settings = null;
  }

  load() {
    const defaults = { ...DEFAULTS, gameDir: this.paths.defaultGameDir };
    let stored = {};
    let fromDatabase = null;
    let fromFile = null;
    const row = this.db.get('SELECT value FROM settings WHERE key = ?', 'settings');
    if (row) {
      try { fromDatabase = parseStored(JSON.parse(row.value)); } catch {}
    }
    try { fromFile = parseStored(this.paths.readSettings()); } catch {}
    // Both copies are written on every save. If one of them is stale (a locked
    // rename, OneDrive sync, a killed process) prefer the one saved last instead
    // of silently rolling personalization back.
    if (fromDatabase && fromFile) stored = freshness(fromFile) >= freshness(fromDatabase) ? fromFile : fromDatabase;
    else stored = fromDatabase || fromFile || {};
    this.settings = this.validate({ ...defaults, ...stored }, { persist: false });
    try {
      this.persist();
    } catch (error) {
      this.logger?.warn('settings', `Could not persist settings: ${error.message}`);
    }
    this.logger?.info('settings', `Loaded settings (gameDir=${this.settings.gameDir}, memory=${this.settings.memoryMb} MB)`);
    return this.get();
  }

  get() {
    if (!this.settings) this.load();
    return { ...this.settings };
  }

  getGameDir() {
    return this.get().gameDir;
  }

  /**
   * Sanitizes settings without throwing. A broken stored value (removed Java,
   * unavailable game folder, folder on a disconnected drive) must never wipe
   * the rest of the personalization - it is repaired to a safe default.
   */
  validate(input, { persist = true } = {}) {
    const output = { ...DEFAULTS, ...input };
    output.gameDir = writableDirectory(output.gameDir, this.paths.defaultGameDir);

    const memory = Number(output.memoryMb);
    if (!Number.isInteger(memory) || memory < 512 || memory > 32768) {
      this.logger?.warn('settings', `Invalid memory value ${output.memoryMb}; using 4096 MB`);
      output.memoryMb = 4096;
    } else {
      output.memoryMb = memory;
    }

    output.javaPath = String(output.javaPath || '').trim();
    if (output.javaPath && !fs.existsSync(output.javaPath)) {
      this.logger?.warn('settings', `Stored Java path is gone (${output.javaPath}); falling back to auto detection`);
      output.javaPath = '';
    }
    output.autoJava = Boolean(output.autoJava);
    if (!output.autoJava && !output.javaPath) output.autoJava = true;
    output.autoDownloadJava = Boolean(output.autoDownloadJava);
    output.lastVersionId = String(output.lastVersionId || '').trim();
    output.closeLauncherOnGameStart = Boolean(output.closeLauncherOnGameStart);
    output.theme = output.theme === 'forest' ? 'vibe' : (THEMES.has(output.theme) ? output.theme : 'vibe');
    const accent = String(output.accent || '').trim();
    output.accent = /^#[0-9a-f]{6}$/i.test(accent) ? accent : '';
    output.glass = Boolean(output.glass);
    output.glassMode = ['off', 'soft', 'frosted', 'ultra'].includes(output.glassMode)
      ? output.glassMode
      : (output.glass === false ? 'off' : 'soft');
    output.reduceMotion = Boolean(output.reduceMotion);
    output.compactMode = Boolean(output.compactMode);
    output.onboardingDone = Boolean(output.onboardingDone);
    output.panorama = String(output.panorama || '').trim();
    output.updateRepo = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(String(output.updateRepo || '').trim())
      ? String(output.updateRepo).trim() : '';

    if (persist) this.settings = output;
    return output;
  }

  save(patch) {
    const input = patch && typeof patch === 'object' ? patch : {};
    this.assertExplicitValues(input);
    const next = this.validate({ ...this.get(), ...input });
    this.settings = next;
    this.persist();
    this.logger?.info('settings', 'Settings saved');
    return this.get();
  }

  // Only values the user just submitted are validated strictly. Inherited
  // values are repaired by validate(), so a stale runtime cannot block saving
  // an unrelated preference such as the theme.
  assertExplicitValues(patch) {
    if (Object.prototype.hasOwnProperty.call(patch, 'memoryMb')) {
      const memory = Number(patch.memoryMb);
      if (!Number.isInteger(memory) || memory < 512) {
        throw new SettingsError('Объём памяти должен быть целым числом от 512 до 32768 МБ.');
      }
      if (memory > 32768) {
        throw new SettingsError('Объём памяти должен быть целым числом от 512 до 32768 МБ.');
      }
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'javaPath')) {
      const javaPath = String(patch.javaPath || '').trim();
      if (javaPath && !fs.existsSync(javaPath)) {
        throw new SettingsError(`Файл Java не найден: ${javaPath}`);
      }
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'autoJava')) {
      const enabled = Boolean(patch.autoJava);
      const javaPath = String(patch.javaPath ?? this.settings?.javaPath ?? '').trim();
      if (!enabled && !javaPath) {
        throw new SettingsError('Выберите java.exe или включите автоматический подбор Java.');
      }
    }
  }

  persist() {
    this.settings.updatedAt = new Date().toISOString();
    let fileError = null;
    let databaseError = null;
    try {
      this.paths.writeSettings(this.settings);
    } catch (error) {
      fileError = error;
      this.logger?.warn('settings', `Could not write settings file: ${error.message}`);
    }
    try {
      this.db.run(
        'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
        'settings',
        JSON.stringify(this.settings),
      );
    } catch (error) {
      databaseError = error;
      this.logger?.warn('settings', `Could not write settings database: ${error.message}`);
    }
    if (fileError && databaseError) throw fileError;
    try {
      this.paths.ensureGame(this.settings.gameDir);
    } catch {}
  }
}

module.exports = { SettingsManager, SettingsError, DEFAULTS };

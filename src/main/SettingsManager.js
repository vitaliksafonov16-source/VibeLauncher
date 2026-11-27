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
  theme: 'forest',
  accent: '',
  glass: true,
  glassMode: 'soft',
  reduceMotion: false,
  panorama: '',
  onboardingDone: false,
  compactMode: false,
  updateRepo: 'vitaliksafonov16-source/VibeLauncher',
};

class SettingsError extends Error {
  constructor(message) {
    super(message);
    this.name = 'SettingsError';
  }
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
    const row = this.db.get('SELECT value FROM settings WHERE key = ?', 'settings');
    if (row) {
      try { stored = JSON.parse(row.value); } catch {}
    } else {
      const fileValue = this.paths.readSettings();
      if (fileValue && typeof fileValue === 'object') stored = fileValue;
    }
    try {
      this.settings = this.validate({ ...defaults, ...stored }, { persist: false });
    } catch (error) {
      this.logger?.warn('settings', `Stored settings are unusable (${error.message}); falling back to defaults`);
      this.settings = this.validate(defaults, { persist: false });
    }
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

  validate(input, { persist = true } = {}) {
    const output = { ...DEFAULTS, ...input };
    let gameDir = String(output.gameDir || this.paths.defaultGameDir).trim();
    if (!gameDir) gameDir = this.paths.defaultGameDir;
    gameDir = path.resolve(gameDir);
    try {
      ensureDir(gameDir);
      fs.accessSync(gameDir, fs.constants.W_OK);
    } catch (error) {
      throw new SettingsError(`Папка игры недоступна для записи: ${gameDir}`);
    }
    output.gameDir = gameDir;

    const memory = Number(output.memoryMb);
    if (!Number.isInteger(memory) || memory < 512 || memory > 32768) {
      throw new SettingsError('Объём памяти должен быть целым числом от 512 до 32768 МБ.');
    }
    output.memoryMb = memory;

    output.javaPath = String(output.javaPath || '').trim();
    if (output.javaPath && !fs.existsSync(output.javaPath)) {
      throw new SettingsError(`Файл Java не найден: ${output.javaPath}`);
    }
    output.autoJava = Boolean(output.autoJava);
    if (!output.autoJava && !output.javaPath) {
      throw new SettingsError('Выберите java.exe или включите автоматический подбор Java.');
    }
    output.autoDownloadJava = Boolean(output.autoDownloadJava);
    output.lastVersionId = String(output.lastVersionId || '').trim();
    output.closeLauncherOnGameStart = Boolean(output.closeLauncherOnGameStart);
    const themes = new Set(['forest', 'ocean', 'amethyst', 'ember', 'sakura', 'mono']);
    output.theme = themes.has(output.theme) ? output.theme : 'forest';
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
    const next = this.validate({ ...this.get(), ...patch });
    this.settings = next;
    this.persist();
    this.logger?.info('settings', 'Settings saved');
    return this.get();
  }

  persist() {
    this.db.run(
      'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      'settings',
      JSON.stringify(this.settings),
    );
    this.paths.writeSettings(this.settings);
    this.paths.ensureGame(this.settings.gameDir);
  }
}

module.exports = { SettingsManager, SettingsError, DEFAULTS };

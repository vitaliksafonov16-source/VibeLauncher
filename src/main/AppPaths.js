'use strict';

const path = require('node:path');
const fs = require('node:fs');
const { ensureDir, writeJsonAtomic, readJson } = require('./Util');

class AppPaths {
  constructor(userDataDir, defaultGameDir) {
    this.dataRoot = path.resolve(userDataDir);
    this.defaultGameDir = path.resolve(defaultGameDir || userDataDir);
    this.launcherDir = path.join(this.dataRoot, 'launcher');
    this.accountsDir = path.join(this.dataRoot, 'accounts');
    this.logsDir = path.join(this.dataRoot, 'logs');
    this.configDir = path.join(this.dataRoot, 'config');
    this.runtimesDir = path.join(this.dataRoot, 'runtimes');
    this.authlibDir = path.join(this.dataRoot, 'authlib');
    this.skinsDir = path.join(this.dataRoot, 'skins');
    this.databaseFile = path.join(this.dataRoot, 'launcher.db');
  }

  ensureBase() {
    for (const dir of [this.dataRoot, this.launcherDir, this.accountsDir, this.logsDir, this.configDir, this.runtimesDir, this.authlibDir, this.skinsDir]) {
      ensureDir(dir);
    }
  }

  versionsDir(gameDir = this.defaultGameDir) { return path.join(gameDir, 'versions'); }
  instancesDir(gameDir = this.defaultGameDir) { return path.join(gameDir, 'instances'); }
  instanceDir(versionId, gameDir = this.defaultGameDir) {
    const safe = String(versionId || '').replace(/[^A-Za-z0-9_.-]/g, '_');
    if (!safe) throw new Error('Не указана версия для папки сборки.');
    return path.join(this.instancesDir(gameDir), safe);
  }
  instanceSubdir(versionId, type, gameDir = this.defaultGameDir) {
    return path.join(this.instanceDir(versionId, gameDir), type);
  }
  ensureInstance(versionId, gameDir = this.defaultGameDir) {
    const instance = this.instanceDir(versionId, gameDir);
    ensureDir(instance);
    for (const type of ['mods', 'shaderpacks', 'resourcepacks', 'saves', 'config', 'logs']) {
      ensureDir(path.join(instance, type));
    }
    // Preserve content from the old shared game directory on first use.
    for (const type of ['mods', 'shaderpacks', 'resourcepacks', 'saves', 'config']) {
      const legacy = path.join(gameDir, type);
      const target = path.join(instance, type);
      try {
        if (fs.existsSync(legacy) && fs.readdirSync(target).length === 0) {
          fs.cpSync(legacy, target, { recursive: true });
        }
      } catch {}
    }
    const legacyOptions = path.join(gameDir, 'options.txt');
    const instanceOptions = path.join(instance, 'options.txt');
    try {
      if (fs.existsSync(legacyOptions) && !fs.existsSync(instanceOptions)) fs.copyFileSync(legacyOptions, instanceOptions);
    } catch {}
    return instance;
  }
  librariesDir(gameDir = this.defaultGameDir) { return path.join(gameDir, 'libraries'); }
  assetsDir(gameDir = this.defaultGameDir) { return path.join(gameDir, 'assets'); }
  versionDir(versionId, gameDir = this.defaultGameDir) { return path.join(this.versionsDir(gameDir), versionId); }
  versionJson(versionId, gameDir = this.defaultGameDir) { return path.join(this.versionDir(versionId, gameDir), `${versionId}.json`); }
  versionClientJar(versionId, gameDir = this.defaultGameDir) { return path.join(this.versionDir(versionId, gameDir), `${versionId}.jar`); }
  nativesDir(versionId, gameDir = this.defaultGameDir) { return path.join(this.versionDir(versionId, gameDir), 'natives'); }
  installMarker(versionId, gameDir = this.defaultGameDir) { return path.join(this.versionDir(versionId, gameDir), 'vibelauncher-install.json'); }
  assetIndexesDir(gameDir = this.defaultGameDir) { return path.join(this.assetsDir(gameDir), 'indexes'); }
  assetObjectsDir(gameDir = this.defaultGameDir) { return path.join(this.assetsDir(gameDir), 'objects'); }
  virtualAssetsDir(indexId, gameDir = this.defaultGameDir) { return path.join(this.assetsDir(gameDir), 'virtual', indexId); }
  legacyResourcesDir(gameDir = this.defaultGameDir) { return path.join(gameDir, 'resources'); }
  manifestCache() { return path.join(this.versionsDir(this.defaultGameDir), 'version_manifest_v2.json'); }
  settingsFile() { return path.join(this.configDir, 'settings.json'); }
  sessionFile() { return path.join(this.configDir, 'session.json'); }
  elybySessionFile() { return path.join(this.configDir, 'elyby-session.json'); }
  microsoftSessionFile() { return path.join(this.configDir, 'microsoft-session.json'); }
  microsoftPendingFile() { return path.join(this.configDir, 'microsoft-pending.json'); }
  recentSessionsFile() { return path.join(this.configDir, 'recent-sessions.json'); }
  authlibInjectorFile() { return path.join(this.authlibDir, 'authlib-injector.jar'); }
  skinFile(id) {
    if (!/^[0-9a-f]{32}$/i.test(String(id || ''))) throw new Error('Некорректный идентификатор скина.');
    return path.join(this.skinsDir, `${id}.png`);
  }
  logFile() { return path.join(this.logsDir, 'launcher.log'); }
  gameLogFile(versionId) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    return path.join(this.logsDir, `${versionId.replace(/[^A-Za-z0-9_.-]/g, '_')}-${stamp}.log`);
  }

  ensureGame(gameDir = this.defaultGameDir) {
    ensureDir(gameDir);
    ensureDir(this.versionsDir(gameDir));
    ensureDir(this.librariesDir(gameDir));
    ensureDir(this.assetsDir(gameDir));
    ensureDir(this.assetIndexesDir(gameDir));
    ensureDir(this.assetObjectsDir(gameDir));
  }

  readSettings() {
    return readJson(this.settingsFile(), null);
  }

  writeSettings(settings) {
    writeJsonAtomic(this.settingsFile(), settings);
  }

  gameLogs() {
    try {
      return fs.readdirSync(this.logsDir)
        .filter((name) => name.endsWith('.log') && name !== 'launcher.log')
        .map((name) => {
          const file = path.join(this.logsDir, name);
          const stat = fs.statSync(file);
          return { name, size: stat.size, modified: stat.mtime.toISOString() };
        })
        .sort((a, b) => b.modified.localeCompare(a.modified));
    } catch {
      return [];
    }
  }
}

module.exports = { AppPaths };

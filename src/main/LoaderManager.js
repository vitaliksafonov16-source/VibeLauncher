'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const AdmZip = require('adm-zip');
const { ensureDir, readJson, writeJsonAtomic } = require('./Util');
const { WINDOWS_ENV, evaluateRules, normalLibraryDownload } = require('./MinecraftRules');

const FABRIC_META = 'https://meta.fabricmc.net/v2';

class LoaderManager {
  constructor({ paths, http, logger, installManager, modrinth, javaManager, versionManager, buildManager }) {
    this.paths = paths;
    this.http = http;
    this.logger = logger;
    this.installManager = installManager;
    this.modrinth = modrinth;
    this.javaManager = javaManager;
    this.versionManager = versionManager;
    this.buildManager = buildManager;
  }

  buildLoaderFile(versionId, gameDir) {
    return path.join(this.paths.instanceDir(versionId, gameDir), 'vibelauncher-loader.json');
  }

  readBuildLoader(versionId, gameDir) {
    try {
      const data = readJson(this.buildLoaderFile(versionId, gameDir), null);
      return data?.profile ? data : null;
    } catch {
      return null;
    }
  }

  writeBuildLoader(versionId, gameDir, loader, loaderVersion, profile) {
    writeJsonAtomic(this.buildLoaderFile(versionId, gameDir), {
      loader,
      loaderVersion,
      profile,
      installedAt: new Date().toISOString(),
    });
  }

  marker(versionId, gameDir) {
    return path.join(this.paths.versionDir(versionId, gameDir), 'vibelauncher-fabric.json');
  }

  forgeMarker(versionId, gameDir) {
    return path.join(this.paths.versionDir(versionId, gameDir), 'vibelauncher-forge.json');
  }

  getForge(versionId, gameDir) {
    const build = this.buildManager?.resolve(versionId, gameDir);
    if (build) {
      const embedded = this.readBuildLoader(versionId, gameDir);
      if (embedded?.loader === 'forge') return { loaderVersion: embedded.loaderVersion, profile: embedded.profile, installedAt: embedded.installedAt };
      if (build.loader !== 'forge') return null;
      try {
        const fallback = readJson(this.forgeMarker(build.baseVersion, gameDir), null);
        return fallback?.profile && fallback?.loaderVersion ? fallback : null;
      } catch { return null; }
    }
    try {
      const data = readJson(this.forgeMarker(versionId, gameDir), null);
      return data?.profile && data?.loaderVersion ? data : null;
    } catch {
      return null;
    }
  }

  getState(versionId, gameDir) {
    const modsDir = this.paths.instanceSubdir(versionId, 'mods', gameDir);
    return {
      fabric: Boolean(this.getFabric(versionId, gameDir)),
      forge: Boolean(this.getForge(versionId, gameDir)),
      modsEnabled: fs.existsSync(modsDir),
      loader: this.getFabric(versionId, gameDir) ? 'fabric' : (this.getForge(versionId, gameDir) ? 'forge' : 'vanilla'),
    };
  }

  async analyzeMods(versionId, gameDir, target) {
    const modsDir = this.paths.instanceSubdir(versionId, 'mods', gameDir);
    let names;
    try { names = await fs.promises.readdir(modsDir); } catch { return []; }
    const result = [];
    for (const name of names) {
      if (!name.toLowerCase().endsWith('.jar')) continue;
      const file = path.join(modsDir, name);
      let fabric = false;
      let forge = false;
      try {
        const zip = new AdmZip(file);
        fabric = Boolean(zip.getEntry('fabric.mod.json'));
        forge = Boolean(zip.getEntry('META-INF/mods.toml')) || Boolean(zip.getEntry('META-INF/neoforge.mods.toml'));
      } catch {}
      const compatible = target === 'fabric' ? fabric : (target === 'forge' ? forge : false);
      if (!compatible) {
        const reason = target === 'fabric'
          ? 'это Forge-мод, а не Fabric'
          : target === 'forge' ? 'это Fabric-мод, а не Forge' : 'это мод, а не ванильный клиент';
        result.push({ name, reason });
      }
      // Large mod folders used to block the main process while every jar was
      // opened; let IPC and the renderer breathe between archives.
      await new Promise((resolve) => setImmediate(resolve));
    }
    return result;
  }

  async disableIncompatibleMods(versionId, gameDir, mods) {
    if (!mods.length) return [];
    const source = this.paths.instanceSubdir(versionId, 'mods', gameDir);
    const target = path.join(this.paths.instanceDir(versionId, gameDir), 'mods.incompatible', new Date().toISOString().replace(/[:.]/g, '-'));
    ensureDir(target);
    const moved = [];
    for (const mod of mods) {
      try {
        await fs.promises.rename(path.join(source, mod.name), path.join(target, mod.name));
        moved.push(mod.name);
      } catch {}
    }
    return moved;
  }

  async switchLoader({ versionId, gameDir, settings, target, acceptRemoval }) {
    if (this.buildManager?.resolve(versionId, gameDir)) throw new Error('Загрузчик отдельной сборки задаётся её modpack-архивом.');
    if (!['fabric', 'forge', 'vanilla'].includes(target)) throw new Error('Неизвестный загрузчик.');
    const state = this.getState(versionId, gameDir);
    const incompatible = await this.analyzeMods(versionId, gameDir, target);
    if (incompatible.length && !acceptRemoval) {
      return { requiresConfirmation: true, target, current: state.loader, incompatible };
    }
    if (target === 'fabric' && !state.fabric) await this.installFabric(versionId, gameDir);
    if (target === 'forge' && !state.forge) await this.installForge({ versionId, gameDir, settings });
    if (incompatible.length) await this.disableIncompatibleMods(versionId, gameDir, incompatible);
    const fabricMarker = this.marker(versionId, gameDir);
    const forgeMarker = this.forgeMarker(versionId, gameDir);
    if (target === 'fabric') {
      if (fs.existsSync(forgeMarker)) {
        try { fs.rmSync(`${forgeMarker}.bak`, { force: true }); } catch {}
        fs.renameSync(forgeMarker, `${forgeMarker}.bak`);
      }
    } else if (target === 'forge') {
      if (fs.existsSync(fabricMarker)) {
        try { fs.rmSync(`${fabricMarker}.bak`, { force: true }); } catch {}
        fs.renameSync(fabricMarker, `${fabricMarker}.bak`);
      }
    } else {
      if (fs.existsSync(fabricMarker)) {
        try { fs.rmSync(`${fabricMarker}.bak`, { force: true }); } catch {}
        fs.renameSync(fabricMarker, `${fabricMarker}.bak`);
      }
      if (fs.existsSync(forgeMarker)) {
        try { fs.rmSync(`${forgeMarker}.bak`, { force: true }); } catch {}
        fs.renameSync(forgeMarker, `${forgeMarker}.bak`);
      }
    }
    this.logger?.info('loader', `Switched ${versionId} to ${target}; moved mods: ${incompatible.length}`);
    return { requiresConfirmation: false, target, current: target, incompatible, moved: incompatible.map((m) => m.name), state: this.getState(versionId, gameDir) };
  }

  async setModsEnabled(versionId, gameDir, enabled) {
    const instance = this.paths.instanceDir(versionId, gameDir);
    const mods = path.join(instance, 'mods');
    const off = path.join(instance, 'mods.off');
    const moveAll = async (from, to) => {
      ensureDir(to);
      for (const name of await fs.promises.readdir(from)) {
        await fs.promises.rename(path.join(from, name), path.join(to, name));
      }
      await fs.promises.rmdir(from);
    };
    const exists = async (dir) => fs.promises.access(dir).then(() => true, () => false);
    if (enabled) {
      if (!(await exists(mods)) && (await exists(off))) await fs.promises.rename(off, mods);
      else if (await exists(off)) await moveAll(off, mods);
    } else if (await exists(mods)) {
      if (!(await exists(off))) await fs.promises.rename(mods, off);
      else await moveAll(mods, off);
    }
    const active = await exists(mods);
    return { enabled: active, count: active ? (await fs.promises.readdir(mods)).length : 0 };
  }

  getFabric(versionId, gameDir) {
    const build = this.buildManager?.resolve(versionId, gameDir);
    if (build) {
      const embedded = this.readBuildLoader(versionId, gameDir);
      if (embedded?.loader === 'fabric') return { loaderVersion: embedded.loaderVersion, profile: embedded.profile, installedAt: embedded.installedAt };
      if (build.loader !== 'fabric') return null;
      try {
        const fallback = readJson(this.marker(build.baseVersion, gameDir), null);
        return fallback?.profile && fallback?.loaderVersion ? fallback : null;
      } catch { return null; }
    }
    try {
      const data = readJson(this.marker(versionId, gameDir), null);
      return data?.profile && data?.loaderVersion ? data : null;
    } catch {
      return null;
    }
  }

  mergeDetails(base, profile) {
    const baseArgs = base.arguments || {};
    const loaderArgs = profile.arguments || {};
    return {
      ...base,
      mainClass: profile.mainClass || base.mainClass,
      libraries: [...(base.libraries || []), ...(profile.libraries || [])],
      arguments: {
        jvm: [...(baseArgs.jvm || []), ...(loaderArgs.jvm || [])],
        game: [...(baseArgs.game || []), ...(loaderArgs.game || [])],
      },
    };
  }

  async installFabric(versionId, gameDir, onProgress, options = {}) {
    const build = this.buildManager?.resolve(versionId, gameDir) || null;
    const targetId = build?.baseVersion || versionId;
    const status = this.installManager.getStatus(targetId, gameDir);
    if (status.state !== 'installed') throw new Error('Сначала установите ванильную версию Minecraft.');
    onProgress?.({ stage: 'fabric', message: 'Получаем версии Fabric Loader…', percent: 0 });
    let loaderVersion = options.loaderVersion || build?.loaderVersion || null;
    let profile;
    if (loaderVersion) {
      profile = await this.http.fetchJson(
        `${FABRIC_META}/versions/loader/${encodeURIComponent(targetId)}/${encodeURIComponent(loaderVersion)}/profile/json`,
        { timeoutMs: 20000 },
      );
      if (!profile?.mainClass) throw new Error(`Fabric Loader ${loaderVersion} не найден для Minecraft ${targetId}.`);
    } else {
      const versions = await this.http.fetchJson(`${FABRIC_META}/versions/loader/${encodeURIComponent(targetId)}`, { timeoutMs: 20000 });
      if (!Array.isArray(versions) || versions.length === 0) throw new Error(`Fabric Loader не поддерживает Minecraft ${targetId}.`);
      const entry = versions.find((item) => item.loader?.stable) || versions[0];
      loaderVersion = entry.loader?.version;
      if (!loaderVersion) throw new Error('Fabric Meta не вернул версию загрузчика.');
      profile = await this.http.fetchJson(
        `${FABRIC_META}/versions/loader/${encodeURIComponent(targetId)}/${encodeURIComponent(loaderVersion)}/profile/json`,
        { timeoutMs: 20000 },
      );
      if (!profile?.mainClass) throw new Error('Fabric Meta вернул некорректный профиль.');
    }
    const libraries = (profile.libraries || []).filter((lib) => evaluateRules(lib.rules, WINDOWS_ENV));
    for (let index = 0; index < libraries.length; index++) {
      const lib = libraries[index];
      const descriptor = normalLibraryDownload(lib);
      if (!descriptor?.url) continue;
      const destination = path.join(this.paths.librariesDir(gameDir), descriptor.path);
      ensureDir(path.dirname(destination));
      onProgress?.({ stage: 'fabric', message: `Fabric: ${lib.name}`, percent: Math.round(((index + 1) / libraries.length) * 100) });
      await this.http.download(descriptor.url, destination, { sha1: descriptor.sha1, size: descriptor.size });
    }
    if (build) {
      this.writeBuildLoader(versionId, gameDir, 'fabric', loaderVersion, profile);
    } else {
      writeJsonAtomic(this.marker(targetId, gameDir), {
        loaderVersion,
        installedAt: new Date().toISOString(),
        profile,
      });
    }
    this.logger?.info('fabric', `Installed Fabric Loader ${loaderVersion} for ${versionId}${build ? ` (base ${targetId})` : ''}`);
    return { loaderVersion, profile };
  }

  async installForge({ versionId, gameDir, settings, onProgress, forgeVersion: pinnedForge = null }) {
    const build = this.buildManager?.resolve(versionId, gameDir) || null;
    const targetId = build?.baseVersion || versionId;
    const status = this.installManager.getStatus(targetId, gameDir);
    if (status.state !== 'installed') throw new Error('Сначала установите ванильную версию Minecraft.');
    onProgress?.({ stage: 'forge', message: 'Получаем версию Forge…', percent: 0 });
    let forgeVersion = pinnedForge || build?.loaderVersion || null;
    if (!forgeVersion) {
      const promotions = await this.http.fetchJson('https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json', { timeoutMs: 20000 });
      const promos = promotions?.promos || {};
      forgeVersion = promos[`${targetId}-recommended`] || promos[`${targetId}-latest`];
      if (!forgeVersion) throw new Error(`Forge не поддерживает Minecraft ${targetId}.`);
    }
    const cacheDir = path.join(this.paths.dataRoot, 'cache');
    const installer = path.join(cacheDir, `forge-${targetId}-${forgeVersion}-installer.jar`);
    ensureDir(cacheDir);
    if (!fs.existsSync(installer) || fs.statSync(installer).size < 1024) {
      const url = `https://maven.minecraftforge.net/net/minecraftforge/forge/${targetId}-${forgeVersion}/forge-${targetId}-${forgeVersion}-installer.jar`;
      onProgress?.({ stage: 'forge', message: `Скачиваем Forge ${forgeVersion}…`, percent: 2 });
      await this.http.download(url, installer, { timeoutMs: 60000 });
    }
    const base = await this.versionManager.getDetails(targetId, { gameDir });
    const requiredMajor = Math.max(8, this.versionManager.javaMajor(base));
    const java = await this.javaManager.resolve({ requiredMajor, settings });
    const profilesFile = path.join(gameDir, 'launcher_profiles.json');
    if (!fs.existsSync(profilesFile)) writeJsonAtomic(profilesFile, { profiles: {}, settings: {}, version: 3 });
    const installerTemp = path.join(cacheDir, 'tmp');
    ensureDir(installerTemp);
    onProgress?.({ stage: 'forge', message: 'Запускаем установщик Forge…', percent: 8 });
    await new Promise((resolve, reject) => {
      const child = spawn(java.path, [`-Djava.io.tmpdir=${installerTemp}`, `-Djna.tmpdir=${installerTemp}`, '-jar', installer, '--installClient', gameDir], { cwd: gameDir, windowsHide: true });
      let output = '';
      const timer = setTimeout(() => { try { child.kill(); } catch {} reject(new Error('Установщик Forge не завершился за 10 минут.')); }, 600000);
      child.stdout.on('data', (chunk) => { output += chunk.toString(); });
      child.stderr.on('data', (chunk) => { output += chunk.toString(); });
      child.once('error', (error) => { clearTimeout(timer); reject(error); });
      child.once('exit', (code) => {
        clearTimeout(timer);
        if (code === 0) { onProgress?.({ stage: 'forge', message: 'Forge установлен', percent: 100 }); resolve(); }
        else reject(new Error(`Установщик Forge завершился с кодом ${code}: ${output.slice(-500)}`));
      });
    });
    const expected = `${targetId}-forge-${forgeVersion}`;
    let profileFile = this.paths.versionJson(expected, gameDir);
    if (!fs.existsSync(profileFile)) {
      const versionsDir = this.paths.versionsDir(gameDir);
      const candidates = fs.existsSync(versionsDir)
        ? fs.readdirSync(versionsDir).filter((name) => name.startsWith(`${targetId}-forge-`)).sort().reverse()
        : [];
      if (!candidates.length) throw new Error('Forge установился, но профиль версии не найден.');
      profileFile = this.paths.versionJson(candidates[0], gameDir);
    }
    const profile = readJson(profileFile);
    if (build) {
      this.writeBuildLoader(versionId, gameDir, 'forge', forgeVersion, profile);
    } else {
      writeJsonAtomic(this.forgeMarker(targetId, gameDir), {
        loaderVersion: forgeVersion,
        installedAt: new Date().toISOString(),
        profile,
      });
    }
    this.logger?.info('forge', `Installed Forge ${forgeVersion} for ${versionId}${build ? ` (base ${targetId})` : ''}`);
    return { loaderVersion: forgeVersion, profile };
  }

  async installPerformance({ versionId, gameDir, onProgress }) {
    const build = this.buildManager?.resolve(versionId, gameDir) || null;
    const gameVersion = build?.baseVersion || versionId;
    const fabric = await this.installFabric(versionId, gameDir, onProgress);
    const projects = ['fabric-api', 'iris'];
    for (let index = 0; index < projects.length; index++) {
      onProgress?.({ stage: 'mods', message: `Установка ${projects[index]}…`, percent: 30 + index * 20 });
      await this.modrinth.install({
        projectId: projects[index],
        versionId,
        target: 'mods',
        gameVersion,
        gameDir,
        loaders: ['fabric'],
      });
    }
    return { loaderVersion: fabric.loaderVersion, mods: projects };
  }
}

module.exports = { LoaderManager };

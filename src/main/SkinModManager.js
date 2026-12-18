'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { ensureDir, readJson, writeJsonAtomic } = require('./Util');

const JAR_NAME = 'CustomSkinLoader_Universal-15.1.jar';

class SkinModManager {
  constructor({ paths, skins, loaders, installManager, logger, appRoot, modrinth, buildManager }) {
    this.paths = paths;
    this.skins = skins;
    this.loaders = loaders;
    this.installManager = installManager;
    this.logger = logger;
    this.appRoot = appRoot;
    this.modrinth = modrinth;
    this.buildManager = buildManager;
    this.jarSource = path.join(appRoot, 'resources', 'skinmod', JAR_NAME);
  }

  markerFile(versionId, gameDir) {
    return path.join(this.paths.instanceDir(versionId, gameDir), 'vibelauncher-skin.json');
  }

  quickSkinDirectory() {
    const appData = process.env.APPDATA || path.join(process.env.USERPROFILE || '', 'AppData', 'Roaming');
    return path.join(appData, 'QuickSkin', 'skins');
  }

  syncQuickSkinLibrary() {
    try {
      const dir = this.quickSkinDirectory();
      ensureDir(dir);
      for (const skin of this.skins.list()) {
        const safe = String(skin.name || 'skin').replace(/[\\/:*?"<>|]/g, '_').slice(0, 48);
        const target = path.join(dir, `VibeLauncher-${safe}-${skin.id.slice(0, 8)}.png`);
        if (!fs.existsSync(target)) fs.writeFileSync(target, Buffer.from(String(skin.image).split(',')[1] || '', 'base64'));
      }
      return dir;
    } catch (error) {
      this.logger?.warn('skins', `Could not sync Quick Skin library: ${error.message}`);
      return null;
    }
  }

  skinDir(versionId, gameDir) {
    return path.join(this.paths.instanceDir(versionId, gameDir), 'CustomSkinLoader', 'LocalSkin', 'skins');
  }

  modFile(versionId, gameDir) {
    return path.join(this.paths.instanceSubdir(versionId, 'mods', gameDir), JAR_NAME);
  }

  getStatus(versionId, gameDir) {
    try {
      const marker = readJson(this.markerFile(versionId, gameDir), null);
      if (!marker?.skinId) return null;
      return { ...marker, installed: fs.existsSync(this.modFile(versionId, gameDir)) };
    } catch {
      return null;
    }
  }

  copyJar(versionId, gameDir) {
    if (!fs.existsSync(this.jarSource)) throw new Error('Skin-мод CustomSkinLoader не найден в сборке лаунчера.');
    ensureDir(path.dirname(this.modFile(versionId, gameDir)));
    fs.writeFileSync(this.modFile(versionId, gameDir), fs.readFileSync(this.jarSource));
  }

  writeLocalSkin(versionId, gameDir, username, bytes) {
    const dir = this.skinDir(versionId, gameDir);
    ensureDir(dir);
    const safeName = String(username || '').replace(/[\\/:*?"<>|]/g, '_');
    if (!safeName) throw new Error('Не удалось определить имя аккаунта для скина.');
    fs.writeFileSync(path.join(dir, `${safeName}.png`), bytes);
    return path.join(dir, `${safeName}.png`);
  }

  async install({ versionId, gameDir, skinId, username, settings }) {
    if (!versionId) throw new Error('Сначала выберите установленную сборку.');
    if (!skinId) throw new Error('Не выбран скин.');
    const build = this.buildManager?.resolve(versionId, gameDir) || null;
    const baseVersion = build?.baseVersion || versionId;
    const status = this.installManager.getStatus(baseVersion, gameDir);
    if (status.state !== 'installed') throw new Error('Сначала установите выбранную версию Minecraft.');
    const bytes = this.skins.read(skinId);
    if (!Buffer.isBuffer(bytes) || bytes.length === 0) throw new Error('Не удалось прочитать PNG-скин.');

    let loader = this.loaders.getFabric(versionId, gameDir) ? 'fabric' : (this.loaders.getForge(versionId, gameDir) ? 'forge' : null);
    if (!loader) {
      try {
        await this.loaders.installFabric(versionId, gameDir);
        loader = 'fabric';
      } catch (fabricError) {
        try {
          await this.loaders.installForge({ versionId, gameDir, settings: settings || { memoryMb: 4096, autoJava: true, autoDownloadJava: true } });
          loader = 'forge';
        } catch (forgeError) {
          throw new Error(`Не удалось установить Fabric/Forge для скин-мода: ${fabricError.message}`);
        }
      }
    }
    this.copyJar(versionId, gameDir);
    const localPath = this.writeLocalSkin(versionId, gameDir, username, bytes);
    this.syncQuickSkinLibrary();
    if (loader === 'fabric' && this.modrinth) {
      try {
        const quick = await this.modrinth.install({
          projectId: 'quick-skin',
          versionId,
          target: 'mods',
          gameVersion: baseVersion,
          gameDir,
          loaders: ['fabric'],
        });
        this.logger?.info('skins', `Quick Skin: ${quick.filename}`);
      } catch (error) {
        this.logger?.warn('skins', `Quick Skin is not available for ${versionId}: ${error.message}`);
      }
    }
    writeJsonAtomic(this.markerFile(versionId, gameDir), {
      skinId,
      username,
      loader,
      installedAt: new Date().toISOString(),
      localPath,
    });
    this.logger?.info('skins', `Installed CustomSkinLoader for ${versionId} (${loader})`);
    return { versionId, loader, localPath, jar: this.modFile(versionId, gameDir) };
  }

  ensureApplied({ versionId, gameDir, username }) {
    const marker = this.getStatus(versionId, gameDir);
    if (!marker?.skinId) return null;
    const bytes = this.skins.read(marker.skinId);
    if (!Buffer.isBuffer(bytes) || bytes.length === 0) return null;
    if (!fs.existsSync(this.modFile(versionId, gameDir))) this.copyJar(versionId, gameDir);
    const localPath = this.writeLocalSkin(versionId, gameDir, username, bytes);
    if (marker.username !== username || marker.localPath !== localPath) {
      writeJsonAtomic(this.markerFile(versionId, gameDir), {
        ...marker,
        username,
        localPath,
        updatedAt: new Date().toISOString(),
      });
    }
    return { versionId, localPath };
  }

  removeSkin(skinId, gameDir) {
    let changed = false;
    const instances = this.paths.instancesDir(gameDir);
    if (!fs.existsSync(instances)) return { removed: false };
    for (const name of fs.readdirSync(instances)) {
      const versionId = name;
      const marker = this.getStatus(versionId, gameDir);
      if (!marker || marker.skinId !== skinId) continue;
      try {
        if (marker.localPath && fs.existsSync(marker.localPath)) fs.rmSync(marker.localPath, { force: true });
      } catch {}
      try { fs.rmSync(this.markerFile(versionId, gameDir), { force: true }); } catch {}
      changed = true;
    }
    return { removed: changed };
  }
}

module.exports = { SkinModManager, JAR_NAME };

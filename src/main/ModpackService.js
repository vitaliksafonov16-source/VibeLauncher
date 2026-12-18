'use strict';

const fs = require('node:fs');
const path = require('node:path');
const AdmZip = require('adm-zip');

function loaderFromDependencies(dependencies = {}) {
  if (dependencies['fabric-loader']) {
    return { loader: 'fabric', loaderVersion: String(dependencies['fabric-loader']) || null };
  }
  if (dependencies.forge) {
    return { loader: 'forge', loaderVersion: String(dependencies.forge) || null };
  }
  if (dependencies.neoforge) {
    throw new Error('Сборка требует NeoForge — VibeLauncher пока поддерживает Fabric и Forge.');
  }
  if (dependencies['quilt-loader']) {
    throw new Error('Сборка требует Quilt — VibeLauncher пока поддерживает Fabric и Forge.');
  }
  return { loader: 'vanilla', loaderVersion: null };
}

function readMrpackIndex(file) {
  let zip;
  try { zip = new AdmZip(file); } catch { throw new Error('Не удалось открыть .mrpack как ZIP-архив.'); }
  const entry = zip.getEntry('modrinth.index.json');
  if (!entry) throw new Error('В .mrpack нет modrinth.index.json.');
  let index;
  try { index = JSON.parse(zip.readAsText(entry)); } catch { throw new Error('modrinth.index.json повреждён.'); }
  const dependencies = index?.dependencies || {};
  const baseVersion = String(dependencies.minecraft || '');
  const { loader, loaderVersion } = loaderFromDependencies(dependencies);
  return {
    name: String(index.name || index.versionId || path.basename(file, path.extname(file))),
    versionId: index.versionId || null,
    baseVersion,
    loader,
    loaderVersion,
    dependencies,
    files: Array.isArray(index.files) ? index.files.length : 0,
  };
}

class ModpackService {
  constructor({ paths, logger, packImporter, buildManager, installManager, loaderManager, versionManager, settings }) {
    this.paths = paths;
    this.logger = logger;
    this.packImporter = packImporter;
    this.buildManager = buildManager;
    this.installManager = installManager;
    this.loaderManager = loaderManager;
    this.versionManager = versionManager;
    this.settings = settings;
  }

  isMrpack(file) {
    if (/\.mrpack$/i.test(file)) return true;
    try {
      const zip = new AdmZip(file);
      return Boolean(zip.getEntry('modrinth.index.json'));
    } catch {
      return false;
    }
  }

  async importFile({
    file,
    gameDir,
    fallbackVersionId = '',
    source = 'mrpack',
    projectId = null,
    modrinthVersionId = null,
    iconUrl = null,
    onProgress,
  }) {
    if (!file || !fs.existsSync(file)) throw new Error('Файл сборки не найден.');
    const index = readMrpackIndex(file);
    const baseVersion = index.baseVersion || String(fallbackVersionId || '');
    if (!baseVersion) throw new Error('В .mrpack не указана версия Minecraft.');
    if (this.versionManager && this.versionManager.versions.length && !this.versionManager.find(baseVersion)) {
      throw new Error(`Minecraft ${baseVersion} из сборки отсутствует в каталоге версий.`);
    }
    const name = index.name || path.basename(file, path.extname(file));
    const { id, dir } = this.buildManager.allocate(name, gameDir);
    const build = {
      format: 1,
      id,
      name,
      baseVersion,
      loader: index.loader,
      loaderVersion: index.loaderVersion,
      source,
      projectId,
      modrinthVersionId,
      iconUrl,
      createdAt: new Date().toISOString(),
    };
    this.buildManager.save(build, gameDir);
    const progress = (data) => {
      try { onProgress?.(data); } catch {}
    };
    try {
      progress({ stage: 'planning', message: `Сборка «${name}»: Minecraft ${baseVersion}${index.loader !== 'vanilla' ? ` · ${index.loader}` : ''}`, percent: 0 });
      const status = this.installManager.getStatus(baseVersion, gameDir);
      if (status.state !== 'installed') {
        progress({ stage: 'download', message: `Установка базовой Minecraft ${baseVersion}…`, percent: 2 });
        await this.installManager.install({
          versionId: baseVersion,
          gameDir,
          onProgress: (data) => progress({
            ...data,
            message: data.message ? `Minecraft ${baseVersion}: ${data.message}` : data.message,
          }),
        });
      }
      if (index.loader === 'fabric') {
        await this.loaderManager.installFabric(id, gameDir, (data) => progress({
          ...data,
          message: data.message ? `Fabric: ${data.message}` : data.message,
        }));
      } else if (index.loader === 'forge') {
        await this.loaderManager.installForge({
          versionId: id,
          gameDir,
          settings: this.settings?.get() || this.settings || {},
          onProgress: (data) => progress({
            ...data,
            message: data.message ? `Forge: ${data.message}` : data.message,
          }),
        });
      }
      progress({ stage: 'mods', message: `Загрузка файлов сборки «${name}»…`, percent: 94 });
      const result = await this.packImporter.importFile(file, { versionId: id, gameDir, instanceDir: dir });
      const saved = this.buildManager.save({
        ...build,
        name: result.name || name,
        files: result.files,
        importedAt: new Date().toISOString(),
      }, gameDir);
      this.logger?.info('builds', `Imported separate build ${id} (${saved.baseVersion}, ${saved.loader}) from ${source}`);
      progress({ stage: 'done', message: `Сборка «${saved.name}» добавлена отдельной версией`, percent: 100 });
      return {
        ...result,
        separate: true,
        buildId: id,
        id,
        name: saved.name || name,
        baseVersion,
        loader: index.loader,
        loaderVersion: index.loaderVersion,
        packPath: dir,
      };
    } catch (error) {
      try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
      throw error;
    }
  }
}

module.exports = { ModpackService, readMrpackIndex, loaderFromDependencies };

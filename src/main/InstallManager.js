'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { ensureDir, readJson, writeJsonAtomic, sha1File, copyFileRetry, isTransientFsError, formatBytes, safeJoin, sleep } = require('./Util');
const {
  WINDOWS_ENV,
  evaluateRules,
  isNativeLibrary,
  nativeDownload,
  nativeCategory,
  normalLibraryDownload,
} = require('./MinecraftRules');
const { extractZipAsync } = require('./Archive');
const { RESOURCES_BASE } = require('../shared/constants');

class InstallError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'InstallError';
    this.code = code;
  }
}

class InstallManager {
  constructor({ paths, versionManager, downloadManager, http, db, logger }) {
    this.paths = paths;
    this.versionManager = versionManager;
    this.downloadManager = downloadManager;
    this.http = http;
    this.db = db;
    this.logger = logger;
    this.controller = null;
    this.installing = false;
  }

  cancel() {
    if (this.controller) {
      this.controller.abort(new Error('Установка отменена пользователем'));
      this.logger.info('install', 'Installation cancellation requested');
    }
  }

  planLibraries(details) {
    const libraries = [];
    const natives = [];
    for (const lib of details.libraries || []) {
      if (!evaluateRules(lib.rules, WINDOWS_ENV)) continue;
      if (isNativeLibrary(lib, WINDOWS_ENV)) {
        const descriptor = nativeDownload(lib, WINDOWS_ENV);
        if (!descriptor?.url) continue;
        const relative = descriptor.path || normalLibraryDownload(lib).path;
        libraries.push({
          kind: 'native',
          name: lib.name,
          url: descriptor.url,
          sha1: descriptor.sha1,
          size: descriptor.size,
          dest: path.join(this.paths.librariesDir(this.currentGameDir), relative),
          relative: path.posix.join('libraries', relative.replace(/\\/g, '/')),
          exclude: lib.extract?.exclude || ['META-INF/'],
          category: nativeCategory(lib),
          natives: true,
        });
      } else {
        const descriptor = normalLibraryDownload(lib);
        if (!descriptor?.url) continue;
        const relative = descriptor.path;
        libraries.push({
          kind: 'library',
          name: lib.name,
          url: descriptor.url,
          sha1: descriptor.sha1,
          size: descriptor.size,
          dest: path.join(this.paths.librariesDir(this.currentGameDir), relative),
          relative: path.posix.join('libraries', relative.replace(/\\/g, '/')),
          natives: false,
        });
      }
    }
    return { libraries, natives: libraries.filter((library) => library.natives) };
  }

  async ensureAssetIndex(details, gameDir, onProgress) {
    const assetIndex = details.assetIndex;
    if (!assetIndex?.id || !assetIndex?.url) return null;
    const file = path.join(this.paths.assetIndexesDir(gameDir), `${assetIndex.id}.json`);
    ensureDir(path.dirname(file));
    let valid = false;
    try {
      const stat = fs.statSync(file);
      if (!assetIndex.size || stat.size === Number(assetIndex.size)) {
        if (!assetIndex.sha1 || (await sha1File(file)).toLowerCase() === String(assetIndex.sha1).toLowerCase()) valid = true;
      }
    } catch {}
    if (!valid) {
      this.logger.info('install', `Downloading asset index ${assetIndex.id}`);
      onProgress?.({
        stage: 'planning',
        message: `Загрузка индекса ресурсов ${assetIndex.id}…`,
        percent: 1,
        bytesLabel: assetIndex.size ? `0 B / ${formatBytes(assetIndex.size)}` : '',
      });
      let lastEmit = 0;
      await this.http.download(assetIndex.url, file, {
        sha1: assetIndex.sha1,
        size: assetIndex.size,
        signal: this.controller?.signal,
        retries: 6,
        onChunk: (_chunk, received, expected) => {
          const now = Date.now();
          if (now - lastEmit < 250) return;
          lastEmit = now;
          const total = expected || assetIndex.size || 0;
          onProgress?.({
            stage: 'planning',
            message: `Загрузка индекса ресурсов ${assetIndex.id}…`,
            percent: 1,
            bytesLabel: total ? `${formatBytes(received)} / ${formatBytes(total)}` : formatBytes(received),
          });
        },
      });
    }
    const index = readJson(file);
    return { ...index, id: assetIndex.id, file };
  }

  assetTasks(index, gameDir) {
    const tasks = [];
    if (!index?.objects) return tasks;
    const objectsDir = this.paths.assetObjectsDir(gameDir);
    for (const [name, object] of Object.entries(index.objects)) {
      if (!object?.hash) continue;
      const hash = String(object.hash);
      tasks.push({
        kind: 'asset',
        name,
        url: `${RESOURCES_BASE}/${hash.slice(0, 2)}/${hash}`,
        sha1: hash,
        size: object.size,
        dest: path.join(objectsDir, hash.slice(0, 2), hash),
        relative: `assets/objects/${hash.slice(0, 2)}/${hash}`,
        optional: false,
      });
    }
    return tasks;
  }

  async plan(details, gameDir, onProgress) {
    this.currentGameDir = gameDir;
    const versionId = details.id;
    const client = details.downloads?.client;
    if (!client?.url) throw new InstallError('NO_CLIENT', `Для версии ${versionId} в метаданных нет клиента.`);
    const clientTask = {
      kind: 'client',
      name: versionId,
      url: client.url,
      sha1: client.sha1,
      size: client.size,
      dest: this.paths.versionClientJar(versionId, gameDir),
      relative: `versions/${versionId}/${versionId}.jar`,
    };
    const { libraries, natives } = this.planLibraries(details);
    const index = await this.ensureAssetIndex(details, gameDir, onProgress);
    const assets = this.assetTasks(index, gameDir);
    const tasks = [clientTask, ...libraries, ...assets];
    return { tasks, libraries, natives, assets, index, clientTask };
  }

  async install({ versionId, gameDir, force = false, onProgress }) {
    if (this.installing) throw new InstallError('BUSY', 'Установка уже выполняется.');
    this.installing = true;
    this.controller = new AbortController();
    const startedAt = Date.now();

    const emit = (payload) => {
      try { onProgress?.(payload); } catch {}
    };

    try {
      emit({ stage: 'planning', message: 'Получение метаданных версии…', percent: 0 });
      const details = await this.versionManager.getDetails(versionId, { gameDir });
      this.paths.ensureGame(gameDir);
      this.logger.info('install', `Installing ${versionId} into ${gameDir} (force=${force})`);
      emit({ stage: 'planning', message: 'Подготовка плана установки...', percent: 0 });
      const plan = await this.plan(details, gameDir, emit);
      const totalBytes = plan.tasks.reduce((sum, task) => sum + (Number(task.size) || 0), 0);
      this.logger.info('install', `${versionId}: ${plan.tasks.length} files, ${formatBytes(totalBytes)} total, ${plan.natives.length} native archives`);

      emit({
        stage: 'download',
        message: `Загрузка ${plan.tasks.length} файлов (${formatBytes(totalBytes)})`,
        percent: 0,
        totalBytes,
        bytesLabel: `0 B / ${formatBytes(totalBytes)}`,
      });

      await this.downloadManager.run(plan.tasks, {
        concurrency: 4,
        force,
        verifyHashes: true,
        signal: this.controller.signal,
        onProgress: (progress) => emit({ stage: 'download', ...progress }),
      });

      emit({ stage: 'natives', message: 'Распаковка нативных библиотек...', percent: 96 });
      const nativesDir = this.paths.nativesDir(versionId, gameDir);
      fs.rmSync(nativesDir, { recursive: true, force: true });
      ensureDir(nativesDir);
      const extractWithRetry = async (zipFile, targetDir, options) => {
        for (let attempt = 0; ; attempt++) {
          try {
            await extractZipAsync(zipFile, targetDir, options);
            return;
          } catch (error) {
            if (!isTransientFsError(error) || attempt >= 3) throw error;
            await sleep(250 * (attempt + 1));
          }
        }
      };
      for (const native of plan.natives) {
        await extractWithRetry(native.dest, nativesDir, { exclude: native.exclude || ['META-INF/'], flatten: true });
        if (native.category) {
          await extractWithRetry(native.dest, path.join(nativesDir, native.category), { exclude: native.exclude || ['META-INF/'], flatten: true });
        }
      }
      const nativeFiles = fs.readdirSync(nativesDir).filter((name) => !name.startsWith('.'));

      emit({ stage: 'assets', message: 'Подготовка ресурсов...', percent: 98 });
      const gameAssetsDir = await this.materializeAssets(plan.index, gameDir);

      const marker = {
        format: 1,
        versionId,
        gameDir,
        installedAt: new Date().toISOString(),
        verifiedAt: new Date().toISOString(),
        javaMajor: this.versionManager.javaMajor(details),
        client: { relative: plan.clientTask.relative, sha1: plan.clientTask.sha1, size: plan.clientTask.size },
        libraries: plan.libraries.map((library) => ({ relative: library.relative, sha1: library.sha1, size: library.size, native: library.natives })),
        nativeFiles,
        assets: plan.index ? {
          indexId: plan.index.id,
          objects: Object.keys(plan.index.objects || {}).length,
          virtual: Boolean(plan.index.virtual),
          mapToResources: Boolean(plan.index.map_to_resources),
          gameAssetsDir,
        } : null,
        files: plan.tasks.length,
        bytes: totalBytes,
      };
      writeJsonAtomic(this.paths.installMarker(versionId, gameDir), marker);
      this.db.run(
        `INSERT INTO installed_versions (version_id, game_dir, installed_at, verified_at, java_major, record_json)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(version_id, game_dir) DO UPDATE SET
           installed_at = excluded.installed_at,
           verified_at = excluded.verified_at,
           java_major = excluded.java_major,
           record_json = excluded.record_json`,
        versionId,
        gameDir,
        marker.installedAt,
        marker.verifiedAt,
        marker.javaMajor,
        JSON.stringify({ files: plan.tasks.length, bytes: totalBytes }),
      );

      const elapsed = ((Date.now() - startedAt) / 1000).toFixed(1);
      this.logger.info('install', `Installed ${versionId} in ${elapsed}s (${plan.tasks.length} files, ${formatBytes(totalBytes)})`);
      emit({ stage: 'done', message: `Установка ${versionId} завершена`, percent: 100, bytesLabel: formatBytes(totalBytes) });
      return { ok: true, versionId, ...marker, elapsedSeconds: Number(elapsed) };
    } catch (error) {
      if (this.controller?.signal.aborted) {
        this.logger.warn('install', `Installation of ${versionId} cancelled`);
        throw new InstallError('CANCELLED', 'Установка отменена.');
      }
      this.logger.error('install', `Installation of ${versionId} failed`, error);
      emit({ stage: 'error', message: error.message, percent: 100 });
      throw error;
    } finally {
      this.installing = false;
      this.controller = null;
    }
  }

  async materializeAssets(index, gameDir) {
    if (!index) return this.paths.assetsDir(gameDir);
    let target = null;
    if (index.map_to_resources) target = this.paths.legacyResourcesDir(gameDir);
    else if (index.virtual) target = this.paths.virtualAssetsDir(index.id, gameDir);
    if (!target) return this.paths.assetsDir(gameDir);
    ensureDir(target);
    const objectsDir = this.paths.assetObjectsDir(gameDir);
    let copied = 0;
    let checked = 0;
    for (const [name, object] of Object.entries(index.objects || {})) {
      if (!object?.hash) continue;
      const source = path.join(objectsDir, object.hash.slice(0, 2), object.hash);
      const dest = safeJoin(target, name);
      try {
        const stat = await fs.promises.stat(dest);
        if (!object.size || stat.size === object.size) continue;
      } catch {}
      await fs.promises.mkdir(path.dirname(dest), { recursive: true });
      await copyFileRetry(source, dest);
      copied++;
      // Legacy resource indexes contain thousands of entries; yielding keeps
      // the installer window responsive while files stream to disk.
      if ((++checked & 31) === 0) await new Promise((resolve) => setImmediate(resolve));
    }
    if (copied > 0) this.logger.info('install', `Materialized ${copied} virtual assets into ${target}`);
    return target;
  }

  listInstalled(gameDir) {
    const dir = this.paths.versionsDir(gameDir);
    const result = [];
    try {
      for (const name of fs.readdirSync(dir)) {
        const marker = this.paths.installMarker(name, gameDir);
        const client = this.paths.versionClientJar(name, gameDir);
        if (fs.existsSync(marker) && fs.existsSync(client)) result.push(name);
      }
    } catch {}
    return result;
  }

  getStatus(versionId, gameDir) {
    const markerFile = this.paths.installMarker(versionId, gameDir);
    const clientFile = this.paths.versionClientJar(versionId, gameDir);
    if (!fs.existsSync(markerFile)) {
      return {
        state: fs.existsSync(clientFile) ? 'partial' : 'not-installed',
        installedAt: null,
        verifiedAt: null,
        clientPresent: fs.existsSync(clientFile),
      };
    }
    try {
      const marker = readJson(markerFile);
      if (!fs.existsSync(clientFile)) return { ...marker, state: 'partial', reason: 'Клиент отсутствует' };
      for (const lib of marker.libraries || []) {
        const file = safeJoin(path.join(gameDir, 'libraries'), String(lib.relative || '').replace(/^libraries[\\/]/, ''));
        if (!fs.existsSync(file)) return { ...marker, state: 'partial', reason: `Отсутствует библиотека ${lib.relative}` };
      }
      const nativesDir = this.paths.nativesDir(versionId, gameDir);
      try {
        if (!fs.existsSync(nativesDir) || fs.readdirSync(nativesDir).length === 0) {
          return { ...marker, state: 'partial', reason: 'Отсутствуют нативные библиотеки' };
        }
      } catch {
        return { ...marker, state: 'partial', reason: 'Нативные библиотеки недоступны' };
      }
      return { ...marker, state: 'installed' };
    } catch (error) {
      return { state: 'partial', reason: `Повреждён маркер установки: ${error.message}`, installedAt: null };
    }
  }

  async verify({ versionId, gameDir, onProgress }) {
    const details = await this.versionManager.getDetails(versionId, { gameDir });
    const plan = await this.plan(details, gameDir);
    const issues = [];
    let checked = 0;
    for (const task of plan.tasks) {
      if (!fs.existsSync(task.dest)) {
        issues.push({ file: task.relative, reason: 'missing' });
      } else if (task.sha1) {
        try {
          const hash = await sha1File(task.dest);
          if (hash.toLowerCase() !== String(task.sha1).toLowerCase()) issues.push({ file: task.relative, reason: 'sha1' });
        } catch (error) {
          issues.push({ file: task.relative, reason: error.message });
        }
      }
      checked++;
      if (onProgress && checked % 50 === 0) onProgress({ stage: 'verify', message: `Проверка файлов: ${checked}/${plan.tasks.length}`, percent: Math.round((checked / plan.tasks.length) * 100) });
    }
    const nativesDir = this.paths.nativesDir(versionId, gameDir);
    if (!fs.existsSync(nativesDir) || fs.readdirSync(nativesDir).length === 0) {
      issues.push({ file: `versions/${versionId}/natives`, reason: 'missing' });
    }
    this.logger.info('install', `Verification of ${versionId}: ${issues.length} issue(s)`);
    return { ok: issues.length === 0, issues, checked, total: plan.tasks.length };
  }
}

module.exports = { InstallManager, InstallError };

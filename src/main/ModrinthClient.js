'use strict';

const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const AdmZip = require('adm-zip');
const { ensureDir, readJson, writeJsonAtomic } = require('./Util');
const { USER_AGENT } = require('../shared/constants');

const API = 'https://api.modrinth.com/v2';
const TARGETS = new Set(['mods', 'shaderpacks', 'resourcepacks']);
const TYPES = { mods: 'mod', shaders: 'shader', resourcepacks: 'resourcepack', modpacks: 'modpack' };
const META_FILE = '.vibelauncher-modrinth.json';

class ModrinthError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'ModrinthError';
    this.code = code;
  }
}

class ModrinthClient {
  constructor({ http, paths, logger }) {
    this.http = http;
    this.paths = paths;
    this.logger = logger;
  }

  async request(url) {
    try {
      return await this.http.fetchJson(url, {
        headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
        timeoutMs: 20000,
      });
    } catch (error) {
      throw new ModrinthError('MODRINTH_UNAVAILABLE', `Modrinth недоступен: ${error.message}`);
    }
  }

  async search({ query = '', type = 'mods', gameVersion = '', loaders = null, offset = 0, limit = 20 } = {}) {
    const projectType = TYPES[type];
    if (!projectType) throw new ModrinthError('BAD_TYPE', 'Неизвестный тип контента Modrinth.');
    const facets = [[`project_type:${projectType}`]];
    if (gameVersion) facets.push([`versions:${gameVersion}`]);
    if (Array.isArray(loaders) && loaders.length) {
      facets.push(loaders.map((loader) => `categories:${loader}`));
    }
    const params = new URLSearchParams({
      query: String(query || '').trim(),
      limit: String(Math.min(50, Math.max(1, Number(limit) || 20))),
      offset: String(Math.max(0, Number(offset) || 0)),
      index: 'relevance',
      facets: JSON.stringify(facets),
    });
    const data = await this.request(`${API}/search?${params.toString()}`);
    const hits = (data.hits || []).map((hit) => ({
      id: hit.project_id,
      slug: hit.slug,
      title: hit.title,
      description: hit.description,
      author: hit.author,
      downloads: hit.downloads || 0,
      follows: hit.follows || 0,
      iconUrl: hit.icon_url || null,
      projectType: hit.project_type,
      versions: hit.versions || [],
    }));
    return { hits, total: data.total_hits || 0, offset: data.offset || 0, limit: data.limit || 20 };
  }

  async project(projectId) {
    try {
      return await this.request(`${API}/project/${encodeURIComponent(projectId)}`);
    } catch (error) {
      if (error instanceof ModrinthError) throw error;
      throw new ModrinthError('NO_PROJECT', `Проект Modrinth ${projectId} не найден.`);
    }
  }

  async versions(projectId, gameVersion, loaders) {
    const params = new URLSearchParams({ game_versions: JSON.stringify([gameVersion]) });
    if (Array.isArray(loaders) && loaders.length) params.set('loaders', JSON.stringify(loaders));
    const versions = await this.request(`${API}/project/${encodeURIComponent(projectId)}/version?${params.toString()}`);
    return Array.isArray(versions) ? versions : [];
  }

  async versionById(id) {
    try {
      return await this.request(`${API}/version/${encodeURIComponent(id)}`);
    } catch {
      return null;
    }
  }

  supported(version, gameVersion, loaders) {
    if (!version?.game_versions?.includes(gameVersion)) return false;
    if (Array.isArray(loaders) && loaders.length && Array.isArray(version.loaders)
        && !version.loaders.some((loader) => loaders.includes(loader))) return false;
    return true;
  }

  async pickVersion(projectId, gameVersion, loaders, requestedVersionId = null) {
    if (requestedVersionId) {
      const exact = await this.versionById(requestedVersionId);
      if (!exact || !this.supported(exact, gameVersion, loaders)) {
        throw new ModrinthError('DEPENDENCY_INCOMPATIBLE', `Зависимость Modrinth ${projectId} несовместима с Minecraft ${gameVersion}.`);
      }
      return exact;
    }
    const versions = await this.versions(projectId, gameVersion, loaders);
    if (!versions.length) {
      throw new ModrinthError('NO_COMPATIBLE', `Нет совместимых файлов ${projectId} для Minecraft ${gameVersion}.`);
    }
    return versions[0];
  }

  dependencyId(dependency) {
    return dependency?.project_id || dependency?.version_id || null;
  }

  async resolve(projectId, requestedVersionId, gameVersion, loaders, state, stack = []) {
    if (!projectId) return null;
    const existing = state.versions.get(projectId);
    if (existing) {
      if (requestedVersionId && existing.version.id !== requestedVersionId) {
        throw new ModrinthError('DEPENDENCY_CONFLICT', `Конфликт версий ${existing.project.title || projectId}: требуется ${requestedVersionId}, выбрана ${existing.version.id}.`);
      }
      return existing;
    }
    if (stack.includes(projectId)) {
      throw new ModrinthError('DEPENDENCY_CYCLE', 'Обнаружена циклическая зависимость Modrinth.');
    }
    const project = await this.project(projectId);
    const already = state.versions.get(project.id);
    if (already) {
      if (requestedVersionId && already.version.id !== requestedVersionId) {
        throw new ModrinthError('DEPENDENCY_CONFLICT', `Конфликт версий ${already.project.title || project.id}: требуется ${requestedVersionId}, выбрана ${already.version.id}.`);
      }
      return already;
    }
    const version = await this.pickVersion(project.id, gameVersion, loaders, requestedVersionId);
    const entry = { project, version, dependencies: [] };
    state.versions.set(project.id, entry);

    for (const dependency of version.dependencies || []) {
      const depProject = dependency.project_id;
      if (!depProject) continue;
      if (dependency.dependency_type === 'incompatible') {
        state.incompatible.set(depProject, dependency.version_id || '*');
        continue;
      }
      if (dependency.dependency_type !== 'required') continue;
      const child = await this.resolve(
        depProject,
        dependency.version_id || null,
        gameVersion,
        loaders,
        state,
        [...stack, projectId],
      );
      if (child) entry.dependencies.push(child);
    }
    return entry;
  }

  checkIncompatibilities(state) {
    for (const [projectId, entry] of state.versions) {
      for (const dependency of entry.version.dependencies || []) {
        if (dependency.dependency_type !== 'incompatible') continue;
        const target = state.versions.get(dependency.project_id);
        if (!target) continue;
        const exact = dependency.version_id;
        if (!exact || target.version.id === exact) {
          throw new ModrinthError(
            'INCOMPATIBLE_MODS',
            `${entry.project.title || projectId} несовместим с ${target.project.title || dependency.project_id}. Выберите другую версию.`,
          );
        }
      }
    }
  }

  async checkInstalledCompatibility(meta, state, target) {
    const installed = meta[target] || {};
    for (const [projectId, entry] of Object.entries(installed)) {
      if (!entry?.versionId || state.versions.has(projectId)) continue;
      const installedVersion = await this.versionById(entry.versionId);
      if (!installedVersion) continue;
      for (const dependency of installedVersion.dependencies || []) {
        if (!state.versions.has(dependency.project_id)) continue;
        const selected = state.versions.get(dependency.project_id);
        if (dependency.dependency_type === 'required'
            && dependency.version_id && selected.version.id !== dependency.version_id) {
          throw new ModrinthError(
            'INCOMPATIBLE_MODS',
            `${entry.title || projectId} требует ${selected.project.title || dependency.project_id} ${dependency.version_id}, а выбрана другая версия. Сначала обновите ${entry.title || projectId}.`,
          );
        }
        if (dependency.dependency_type === 'incompatible'
            && (!dependency.version_id || selected.version.id === dependency.version_id)) {
          throw new ModrinthError(
            'INCOMPATIBLE_MODS',
            `${entry.title || projectId} несовместим с ${selected.project.title || dependency.project_id}.`,
          );
        }
      }
    }
  }

  metaFile(versionId, gameDir) {
    return path.join(this.paths.instanceDir(versionId, gameDir), META_FILE);
  }

  readMeta(versionId, gameDir) {
    try { return readJson(this.metaFile(versionId, gameDir), { mods: {}, shaderpacks: {}, resourcepacks: {} }); }
    catch { return { mods: {}, shaderpacks: {}, resourcepacks: {} }; }
  }

  writeMeta(versionId, gameDir, meta) {
    ensureDir(path.dirname(this.metaFile(versionId, gameDir)));
    writeJsonAtomic(this.metaFile(versionId, gameDir), meta);
  }

  jarProjectId(file) {
    try {
      const zip = new AdmZip(file);
      const fabric = zip.getEntry('fabric.mod.json');
      if (fabric) {
        const data = JSON.parse(zip.readAsText(fabric));
        if (data?.id) return String(data.id);
      }
      const toml = zip.getEntry('META-INF/mods.toml');
      if (toml) {
        const text = zip.readAsText(toml);
        const match = text.match(/modId\s*=\s*["']([^"']+)["']/);
        if (match) return match[1];
      }
    } catch {}
    return null;
  }

  sha1File(file) {
    return new Promise((resolve, reject) => {
      const hash = crypto.createHash('sha1');
      const stream = fs.createReadStream(file);
      stream.on('error', reject);
      stream.on('data', (chunk) => hash.update(chunk));
      stream.on('end', () => resolve(hash.digest('hex')));
    });
  }

  async removeOldFiles(directory, project, meta, target) {
    const old = meta[target]?.[project.id];
    if (old?.filename) {
      try { await fs.promises.rm(path.join(directory, old.filename), { force: true }); }
      catch (error) { throw new ModrinthError('FILE_LOCKED', `Файл ${old.filename} занят. Закрой Minecraft и повтори установку.`); }
    }
    let entries;
    try { entries = await fs.promises.readdir(directory); } catch { return; }
    let index = 0;
    for (const name of entries) {
      if (!name.toLowerCase().endsWith('.jar')) continue;
      const full = path.join(directory, name);
      const id = this.jarProjectId(full);
      if (id && (id === project.id || id === project.slug)) {
        try { await fs.promises.rm(full, { force: true }); }
        catch (error) { throw new ModrinthError('FILE_LOCKED', `Файл ${name} занят. Закрой Minecraft и повтори установку.`); }
      }
      // Zip parsing is synchronous; let the main process breathe between jars so
      // the window keeps responding while a large library is cleaned up.
      if (++index % 6 === 0) await new Promise((resolve) => setImmediate(resolve));
    }
  }

  async install({ projectId, versionId, target, gameVersion, gameDir, loaders = null }) {
    if (!projectId) throw new ModrinthError('BAD_PROJECT', 'Не выбран проект Modrinth.');
    if (!versionId) throw new ModrinthError('NO_VERSION', 'Сначала выберите версию Minecraft.');
    if (!TARGETS.has(target)) throw new ModrinthError('BAD_TARGET', 'Неизвестная папка установки.');
    const state = { versions: new Map(), incompatible: new Map() };
    const root = await this.resolve(projectId, null, gameVersion, loaders, state);
    this.checkIncompatibilities(state);
    this.paths.ensureInstance(versionId, gameDir);
    const meta = this.readMeta(versionId, gameDir);
    await this.checkInstalledCompatibility(meta, state, target);
    const installed = [];

    const ordered = [];
    const add = (entry) => {
      if (!entry || ordered.includes(entry)) return;
      for (const child of entry.dependencies) add(child);
      ordered.push(entry);
    };
    add(root);

    for (const entry of ordered) {
      const version = entry.version;
      const file = (version.files || []).find((item) => item.primary) || version.files?.[0];
      if (!file?.url || !file?.filename) {
        throw new ModrinthError('NO_FILE', `У версии ${entry.project.title || entry.project.id} нет файла.`);
      }
      const directory = this.paths.instanceSubdir(versionId, target, gameDir);
      ensureDir(directory);
      const filename = path.basename(file.filename);
      const destination = path.join(directory, filename);
      let alreadyValid = false;
      if (fs.existsSync(destination)) {
        try {
          alreadyValid = Boolean(file.hashes?.sha1) && (await this.sha1File(destination)) === String(file.hashes.sha1).toLowerCase();
        } catch {
          alreadyValid = false;
        }
      }
      if (alreadyValid) {
        meta[target] = meta[target] || {};
        meta[target][entry.project.id] = {
          filename,
          versionId: version.id,
          versionNumber: version.version_number,
          title: entry.project.title,
          installedAt: new Date().toISOString(),
        };
        installed.push({ projectId: entry.project.id, title: entry.project.title, version: version.version_number, filename, path: destination });
        this.logger?.info('modrinth', `Already installed ${entry.project.id} ${version.version_number}`);
        continue;
      }
      await this.removeOldFiles(directory, entry.project, meta, target);
      try { fs.rmSync(destination, { force: true }); }
      catch { throw new ModrinthError('FILE_LOCKED', `Файл ${filename} занят. Закрой Minecraft и повтори установку.`); }
      await this.http.download(file.url, destination, { sha1: file.hashes?.sha1, size: file.size });
      meta[target] = meta[target] || {};
      meta[target][entry.project.id] = {
        filename,
        versionId: version.id,
        versionNumber: version.version_number,
        title: entry.project.title,
        installedAt: new Date().toISOString(),
      };
      installed.push({ projectId: entry.project.id, title: entry.project.title, version: version.version_number, filename, path: destination });
      this.logger?.info('modrinth', `Installed ${entry.project.id} ${version.version_number} -> ${destination}`);
    }
    this.writeMeta(versionId, gameDir, meta);
    const primary = installed[installed.length - 1];
    return {
      projectId,
      version: primary?.version,
      filename: primary?.filename,
      path: primary?.path,
      title: primary?.title,
      installed,
      dependencies: installed.length - 1,
    };
  }
}

module.exports = { ModrinthClient, ModrinthError };

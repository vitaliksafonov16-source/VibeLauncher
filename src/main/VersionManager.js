'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { MANIFEST_URL, VERSION_TYPES } = require('../shared/constants');
const { ensureDir, readJson, writeJsonAtomic } = require('./Util');

const CACHE_MAX_AGE_MS = 6 * 60 * 60 * 1000;

class VersionManager {
  constructor({ paths, logger, http }) {
    this.paths = paths;
    this.logger = logger;
    this.http = http;
    this.versions = [];
    this.latest = { release: null, snapshot: null };
    this.fetchedAt = null;
    this.source = 'none';
    this.loadPromise = null;
    this.refreshPromise = null;
  }

  normalizeType(type) {
    return VERSION_TYPES[type] || type || 'Unknown';
  }

  cacheFile() {
    return this.paths.manifestCache();
  }

  readCache() {
    try {
      const cached = readJson(this.cacheFile());
      if (cached && Array.isArray(cached.manifest?.versions)) return cached;
    } catch (error) {
      if (error.code !== 'ENOENT') this.logger.warn('versions', `Manifest cache is unreadable: ${error.message}`);
    }
    return null;
  }

  async load({ force = false } = {}) {
    if (this.loadPromise) return this.loadPromise;
    this.loadPromise = this.loadInternal({ force }).finally(() => {
      this.loadPromise = null;
    });
    return this.loadPromise;
  }

  async loadInternal({ force }) {
    const cached = this.readCache();
    const cacheAge = cached?.fetchedAt ? Date.now() - Date.parse(cached.fetchedAt) : Infinity;

    // Speed first: any usable cache is painted immediately. A stale cache is
    // refreshed in the background and picked up by the next list call.
    if (!force && cached) {
      this.applyManifest(cached.manifest, { source: 'cache', fetchedAt: cached.fetchedAt });
      if (cacheAge >= CACHE_MAX_AGE_MS) this.refreshInBackground();
      return this.list();
    }

    try {
      const manifest = await this.fetchManifest();
      this.persistManifest(manifest);
      this.applyManifest(manifest, { source: 'network', fetchedAt: new Date().toISOString() });
      this.logger.info('versions', `Loaded ${this.versions.length} versions from Mojang manifest (latest release ${manifest.latest?.release})`);
      return this.list();
    } catch (error) {
      if (cached) {
        this.applyManifest(cached.manifest, { source: 'stale-cache', fetchedAt: cached.fetchedAt });
        this.logger.warn('versions', `Version manifest refresh failed, using cached list: ${error.message}`);
        return this.list({ warning: `Не удалось обновить список: ${error.message}. Использован кэш.` });
      }
      this.logger.error('versions', 'Failed to load Mojang version manifest', error);
      throw new Error(`Не удалось загрузить список версий Minecraft: ${error.message}`);
    }
  }

  async fetchManifest() {
    const manifest = await this.http.withRetry(
      'version manifest',
      () => this.http.fetchJson(MANIFEST_URL, { timeoutMs: 45000 }),
      { retries: 4 },
    );
    if (!manifest || !Array.isArray(manifest.versions)) throw new Error('Mojang manifest has no versions array');
    return manifest;
  }

  persistManifest(manifest) {
    writeJsonAtomic(this.cacheFile(), { fetchedAt: new Date().toISOString(), manifest });
  }

  refreshInBackground() {
    if (this.refreshPromise) return this.refreshPromise;
    this.refreshPromise = (async () => {
      try {
        const manifest = await this.fetchManifest();
        this.persistManifest(manifest);
        this.applyManifest(manifest, { source: 'network', fetchedAt: new Date().toISOString() });
        this.logger.info('versions', `Background manifest refresh complete (${manifest.versions.length} versions)`);
      } catch (error) {
        this.logger.warn('versions', `Background manifest refresh failed: ${error.message}`);
      } finally {
        this.refreshPromise = null;
      }
    })();
    return this.refreshPromise;
  }

  applyManifest(manifest, { source, fetchedAt }) {
    this.latest = {
      release: manifest.latest?.release || null,
      snapshot: manifest.latest?.snapshot || null,
    };
    this.fetchedAt = fetchedAt || new Date().toISOString();
    this.source = source;
    this.versions = manifest.versions.map((version, index) => ({
      id: version.id,
      type: version.type,
      typeLabel: this.normalizeType(version.type),
      url: version.url,
      time: version.time,
      releaseTime: version.releaseTime,
      sha1: version.sha1,
      complianceLevel: version.complianceLevel,
      latestRelease: version.id === this.latest.release,
      latestSnapshot: version.id === this.latest.snapshot,
      order: index,
    }));
  }

  list(extra = {}) {
    return {
      versions: this.versions,
      latest: this.latest,
      fetchedAt: this.fetchedAt,
      source: this.source,
      ...extra,
    };
  }

  find(versionId) {
    return this.versions.find((version) => version.id === versionId) || null;
  }

  async getDetails(versionId, { gameDir, force = false } = {}) {
    if (!versionId) throw new Error('Версия не выбрана.');
    if (this.versions.length === 0) await this.load();
    const entry = this.find(versionId);
    if (!entry) throw new Error(`Версия ${versionId} отсутствует в манифесте. Обновите список версий.`);
    const baseDir = gameDir || this.paths.defaultGameDir;
    const metaFile = this.paths.versionJson(versionId, baseDir);
    if (!force && fs.existsSync(metaFile)) {
      try {
        return readJson(metaFile);
      } catch (error) {
        this.logger.warn('versions', `Cached metadata for ${versionId} is broken: ${error.message}`);
      }
    }
    const details = await this.http.withRetry(
      `metadata ${versionId}`,
      () => this.http.fetchJson(entry.url, { timeoutMs: 45000 }),
      { retries: 4 },
    );
    if (!details || details.id !== versionId) {
      throw new Error(`Mojang вернул некорректные метаданные для ${versionId}.`);
    }
    writeJsonAtomic(metaFile, details);
    return details;
  }

  javaMajor(details) {
    if (details?.javaVersion?.majorVersion) return Number(details.javaVersion.majorVersion);
    const id = String(details?.id || '');
    if (/^1\.(?:2[0-9]|[3-9][0-9])(?:\.|$)/.test(id)) return 21;
    if (/^1\.(?:18|19|20)(?:\.|$)/.test(id)) return 17;
    if (/^1\.17(?:\.|$)/.test(id)) return 16;
    return 8;
  }
}

module.exports = { VersionManager, CACHE_MAX_AGE_MS };

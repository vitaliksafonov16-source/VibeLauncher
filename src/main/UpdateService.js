'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

function compareVersions(a, b) {
  const left = String(a || '').replace(/^v/i, '').split(/[-+]/)[0].split('.').map(Number);
  const right = String(b || '').replace(/^v/i, '').split(/[-+]/)[0].split('.').map(Number);
  for (let i = 0; i < 3; i += 1) {
    const x = Number.isFinite(left[i]) ? left[i] : 0;
    const y = Number.isFinite(right[i]) ? right[i] : 0;
    if (x !== y) return x > y ? 1 : -1;
  }
  return 0;
}

class UpdateService {
  constructor({ settings, logger, appVersion, installDir, fetchImpl = globalThis.fetch }) {
    this.settings = settings;
    this.logger = logger;
    this.appVersion = appVersion;
    this.installDir = installDir;
    this.fetch = fetchImpl;
    this.lastCheck = null;
    this.lastCheckAt = 0;
    this.cacheMs = 30 * 60 * 1000;
  }

  repo() {
    const value = String(this.settings.get().updateRepo || process.env.VIBE_UPDATE_REPO || '').trim();
    return /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(value) ? value : '';
  }

  resolveDownload() {
    return path.join(os.tmpdir(), `VibeLauncher-Update-${Date.now()}.exe`);
  }

  async check({ force = false } = {}) {
    if (!force && this.lastCheck && Date.now() - this.lastCheckAt < this.cacheMs) return this.lastCheck;
    const repo = this.repo();
    if (!repo) return { configured: false, available: false, current: this.appVersion, reason: 'Укажите GitHub-репозиторий в настройках.' };
    try {
      const response = await this.fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
        headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'VibeLauncher-Updater' },
      });
      if (!response.ok) throw new Error(`GitHub API: ${response.status}`);
      const release = await response.json();
      const version = String(release.tag_name || '').replace(/^v/i, '');
      let info = {
        version,
        notes: release.body || '',
        publishedAt: release.published_at || '',
        url: release.assets?.find((asset) => /\.exe$/i.test(asset.name))?.browser_download_url || '',
        sha256: '',
      };
      const manifest = release.assets?.find((asset) => /^latest\.json$/i.test(asset.name));
      if (manifest) {
        try {
          const manifestResponse = await this.fetch(manifest.browser_download_url, { headers: { 'User-Agent': 'VibeLauncher-Updater' } });
          if (manifestResponse.ok) {
            const data = await manifestResponse.json();
            info = { ...info, ...data, version: data.version || version, url: data.url || info.url, sha256: data.sha256 || '' };
          }
        } catch {}
      }
      const result = {
        configured: true,
        current: this.appVersion,
        latest: info.version,
        notes: info.notes,
        publishedAt: info.publishedAt,
        url: info.url,
        sha256: info.sha256,
        available: compareVersions(info.version, this.appVersion) > 0,
        repo,
      };
      this.lastCheck = result;
      this.lastCheckAt = Date.now();
      return result;
    } catch (error) {
      this.logger?.warn('update', `Update check failed: ${error.message}`);
      return { configured: true, available: false, current: this.appVersion, error: error.message, repo };
    }
  }

  async download(update) {
    if (!update?.url) throw new Error('В релизе нет ссылки на установщик.');
    const response = await this.fetch(update.url, { headers: { 'User-Agent': 'VibeLauncher-Updater' } });
    if (!response.ok) throw new Error(`Скачивание: ${response.status}`);
    const buffer = Buffer.from(await response.arrayBuffer());
    if (update.sha256) {
      const actual = crypto.createHash('sha256').update(buffer).digest('hex');
      if (actual.toLowerCase() !== String(update.sha256).toLowerCase()) throw new Error('SHA-256 установщика не совпал.');
    }
    const file = this.resolveDownload();
    fs.writeFileSync(file, buffer);
    return file;
  }
}

module.exports = { UpdateService, compareVersions };

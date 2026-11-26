'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { ensureDir } = require('./Util');
const { inspectPng } = require('./SkinManager');

const CACHE_TTL = 10 * 60 * 1000;

class AccountSkinService {
  constructor({ paths, http, logger, skins, skinMod, microsoft }) {
    this.paths = paths;
    this.http = http;
    this.logger = logger;
    this.skins = skins;
    this.skinMod = skinMod;
    this.microsoft = microsoft;
    this.memory = new Map();
    this.cacheDir = path.join(this.paths.dataRoot, 'cache', 'account-skins');
  }

  async fetchImage(url, key) {
    const cached = this.memory.get(key);
    if (cached && Date.now() - cached.at < CACHE_TTL) return cached;
    ensureDir(this.cacheDir);
    const file = path.join(this.cacheDir, `${key.replace(/[^A-Za-z0-9_.-]/g, '_')}.png`);
    try {
      const stat = fs.existsSync(file) ? fs.statSync(file) : null;
      if (stat && stat.isFile() && Date.now() - stat.mtimeMs < CACHE_TTL) {
        const bytes = fs.readFileSync(file);
        const meta = inspectPng(bytes);
        const result = { bytes, width: meta.width, height: meta.height, at: Date.now() };
        this.memory.set(key, result);
        return result;
      }
    } catch {}
    const response = await this.http.fetch(url, { timeoutMs: 15000, headers: { Accept: 'image/png' } });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const bytes = Buffer.from(await response.arrayBuffer());
    const meta = inspectPng(bytes);
    fs.writeFileSync(file, bytes);
    const result = { bytes, width: meta.width, height: meta.height, at: Date.now() };
    this.memory.set(key, result);
    return result;
  }

  dataUrl(bytes) {
    return `data:image/png;base64,${bytes.toString('base64')}`;
  }

  async getElySkin(user) {
    if (!user?.username) return null;
    const key = `ely-${user.uuid || user.username}`;
    const image = await this.fetchImage(`https://skinsystem.ely.by/skins/${encodeURIComponent(user.username)}.png`, key);
    return {
      id: `ely-account:${user.uuid || user.username}`,
      name: user.username,
      width: image.width,
      height: image.height,
      image: this.dataUrl(image.bytes),
      account: true,
      provider: 'elyby',
    };
  }

  async getMicrosoftSkin(user) {
    if (!user?.uuid || !this.microsoft?.getSkinTexture) return null;
    const texture = await this.microsoft.getSkinTexture();
    if (!texture?.bytes) return null;
    return {
      id: `microsoft-account:${user.uuid}`,
      name: user.username,
      width: texture.width,
      height: texture.height,
      image: this.dataUrl(texture.bytes),
      account: true,
      provider: 'microsoft',
    };
  }

  async getAccountSkin({ user, versionId, gameDir }) {
    if (!user) return null;
    try {
      if (user.provider === 'elyby') return await this.getElySkin(user);
      if (user.provider === 'microsoft') return await this.getMicrosoftSkin(user);
      if (user.provider === 'vibelauncher' || user.provider === 'local') {
        const marker = this.skinMod?.getStatus(versionId, gameDir);
        if (marker?.skinId) {
          const skin = this.skins.list().find((entry) => entry.id === marker.skinId);
          if (skin) return skin;
        }
      }
    } catch (error) {
      this.logger?.warn('skins', `Could not load account skin: ${error.message}`);
    }
    return null;
  }
}

module.exports = { AccountSkinService };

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

  listAppliedSkins(gameDir) {
    const instances = this.paths.instancesDir(gameDir);
    if (!fs.existsSync(instances)) return [];
    const entries = [];
    for (const versionId of fs.readdirSync(instances)) {
      try {
        const marker = this.skinMod?.getStatus(versionId, gameDir);
        if (!marker?.skinId) continue;
        const stamp = fs.statSync(this.skinMod.markerFile(versionId, gameDir)).mtimeMs;
        entries.push({ skinId: marker.skinId, at: stamp });
      } catch {}
    }
    return entries.sort((a, b) => b.at - a.at);
  }

  async getAccountSkin({ user, versionId, gameDir }) {
    if (!user) return null;
    try {
      if (user.provider === 'elyby') return await this.getElySkin(user);
      if (user.provider === 'microsoft') return await this.getMicrosoftSkin(user);
      if (user.provider === 'vibelauncher' || user.provider === 'local') {
        const library = this.skins?.list?.() || [];
        const byId = new Map(library.map((skin) => [skin.id, skin]));
        // 1. Skin applied to the selected build.
        const marker = this.skinMod?.getStatus(versionId, gameDir);
        if (marker?.skinId && byId.has(marker.skinId)) return byId.get(marker.skinId);
        // 2. The selected build may be a fresh install or a modpack without its
        //    own skin marker. Keep showing the user's skin from the instance
        //    where it was applied last instead of dropping to the placeholder.
        for (const entry of this.listAppliedSkins(gameDir)) {
          if (byId.has(entry.skinId)) return byId.get(entry.skinId);
        }
        // 3. Nothing applied yet: preview the newest imported skin.
        if (library.length) return library[0];
      }
    } catch (error) {
      this.logger?.warn('skins', `Could not load account skin: ${error.message}`);
    }
    return null;
  }
}

module.exports = { AccountSkinService };

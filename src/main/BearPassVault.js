'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { safeStorage } = require('electron');
const { ensureDir, readJson, writeJsonAtomic } = require('./Util');

const DEFAULT_FOLDER = 'VibeLauncher';

class BearPassVault {
  constructor({ paths, logger, folderName = DEFAULT_FOLDER, certificatePath } = {}) {
    this.paths = paths;
    this.logger = logger;
    this.folderName = folderName;
    this.vaultFile = path.join(this.paths.configDir, 'bearpass-vault.json');
    this.keyFile = path.join(this.paths.configDir, 'bearpass.key');
    this.certificatePath = certificatePath || process.env.VIBE_BEARPASS_CERT_PATH || path.join(os.homedir(), 'Downloads', 'generatedDigital.pfx');
    this.entries = [];
    ensureDir(path.dirname(this.vaultFile));
    this.load();
  }

  getFallbackKey() {
    try {
      const existing = fs.readFileSync(this.keyFile, 'utf8').trim();
      if (existing) return Buffer.from(existing, 'base64');
    } catch {}
    const key = crypto.randomBytes(32);
    try {
      fs.writeFileSync(this.keyFile, key.toString('base64'), { mode: 0o600 });
    } catch {}
    return key;
  }

  encryptSecret(value) {
    if (safeStorage && safeStorage.isEncryptionAvailable()) {
      return safeStorage.encryptString(value).toString('base64');
    }
    const key = this.getFallbackKey();
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64');
  }

  decryptSecret(value) {
    if (typeof value !== 'string' || !value) return '';
    if (safeStorage && safeStorage.isEncryptionAvailable()) {
      try {
        return safeStorage.decryptString(Buffer.from(value, 'base64')).toString();
      } catch (error) {
        this.logger?.warn('vault', 'Failed to decrypt BearPass stored secret with safeStorage', error);
      }
    }
    try {
      const payload = Buffer.from(value, 'base64');
      const iv = payload.subarray(0, 12);
      const tag = payload.subarray(12, 28);
      const encrypted = payload.subarray(28);
      const cipher = crypto.createDecipheriv('aes-256-gcm', this.getFallbackKey(), iv);
      cipher.setAuthTag(tag);
      return Buffer.concat([cipher.update(encrypted), cipher.final()]).toString('utf8');
    } catch (error) {
      this.logger?.warn('vault', 'Failed to decrypt BearPass stored secret with fallback key', error);
      return '';
    }
  }

  resolveCertificate() {
    if (!this.certificatePath) return null;
    try {
      if (fs.existsSync(this.certificatePath)) return this.certificatePath;
    } catch {}
    return null;
  }

  certificateStatus() {
    const certPath = this.resolveCertificate();
    if (!certPath) {
      return { enabled: false, present: false, reason: 'Certificate not provided' };
    }
    try {
      const stats = fs.statSync(certPath);
      return {
        enabled: stats.size > 0,
        present: true,
        size: stats.size,
        path: certPath,
        isPkcs12: /\.pfx$/i.test(certPath),
        passwordRequired: true,
      };
    } catch (error) {
      return { enabled: false, present: false, path: certPath, reason: error.message };
    }
  }

  load() {
    try {
      const data = readJson(this.vaultFile, { folder: this.folderName, entries: [] });
      if (data && Array.isArray(data.entries)) {
        this.entries = data.entries;
        return this.entries;
      }
      if (data && Array.isArray(data.payload)) {
        this.entries = data.payload;
      }
    } catch (error) {
      this.logger?.warn('vault', 'Could not load BearPass vault', error);
    }
    this.entries = [];
    return this.entries;
  }

  persist() {
    const payload = {
      folder: this.folderName,
      updatedAt: new Date().toISOString(),
      entries: this.entries,
      provider: 'bearpass',
    };
    const raw = JSON.stringify(payload, null, 2);
    if (safeStorage && safeStorage.isEncryptionAvailable()) {
      writeJsonAtomic(this.vaultFile, {
        encrypted: true,
        payload: safeStorage.encryptString(raw).toString('base64'),
      });
      return;
    }
    writeJsonAtomic(this.vaultFile, { encrypted: false, payload: raw });
  }

  readEntries() {
    try {
      const raw = readJson(this.vaultFile, { encrypted: false, payload: '[]' });
      if (!raw || typeof raw !== 'object') return [];
      if (raw.encrypted && typeof raw.payload === 'string') {
        const plaintext = safeStorage && safeStorage.isEncryptionAvailable()
          ? safeStorage.decryptString(Buffer.from(raw.payload, 'base64'))
          : raw.payload;
        const parsed = JSON.parse(plaintext);
        return Array.isArray(parsed.entries) ? parsed.entries : [];
      }
      if (Array.isArray(raw.entries)) return raw.entries;
      if (typeof raw.payload === 'string') {
        try {
          const parsed = JSON.parse(raw.payload);
          return Array.isArray(parsed.entries) ? parsed.entries : [];
        } catch {}
      }
    } catch (error) {
      this.logger?.warn('vault', 'Could not decrypt BearPass vault', error);
    }
    return [];
  }

  async store({ username, password, nickname, provider = 'vibelauncher' }) {
    if (typeof username !== 'string' || !username.trim()) {
      throw new Error('Имя пользователя не задано.');
    }
    if (typeof password !== 'string' || password.length === 0) {
      throw new Error('Пароль не задан.');
    }

    const entry = {
      id: crypto.randomUUID(),
      folder: this.folderName,
      provider,
      username: username.trim(),
      nickname: (nickname || username).trim(),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      secret: this.encryptSecret(password),
    };

    const entries = this.readEntries();
    const index = entries.findIndex((item) => item.provider === entry.provider && item.username.toLowerCase() === entry.username.toLowerCase());
    if (index >= 0) entries[index] = entry;
    else entries.push(entry);
    this.entries = entries;
    this.persist();
    return { id: entry.id, username: entry.username, provider: entry.provider };
  }

  list() {
    return this.readEntries();
  }
}

module.exports = { BearPassVault };

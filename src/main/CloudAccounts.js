'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { ensureDir, readJson, writeJsonAtomic } = require('./Util');

/**
 * Lightweight "cloud" account registry. It stores only scrypt hashes, never
 * plaintext passwords. The file is placed in the user's OneDrive folder so
 * another device signed into the same OneDrive can verify the same login.
 */
class CloudAccounts {
  constructor({ logger, file } = {}) {
    this.logger = logger;
    this.file = file || this.defaultFile();
    if (this.file) ensureDir(path.dirname(this.file));
  }

  defaultFile() {
    const candidates = [
      process.env.VIBE_CLOUD_ACCOUNTS_FILE,
      process.env.OneDrive,
      process.env.OneDriveConsumer,
      process.env.OneDriveCommercial,
      path.join(os.homedir(), 'OneDrive'),
    ].filter(Boolean);
    for (const dir of candidates) {
      try {
        if (!fs.existsSync(dir)) continue;
        return path.join(dir, 'VibeLauncher', 'accounts-cloud.json');
      } catch {}
    }
    return null;
  }

  status() {
    return { enabled: Boolean(this.file), file: this.file };
  }

  read() {
    if (!this.file) return { version: 1, users: {} };
    const data = readJson(this.file, { version: 1, users: {} });
    return data && typeof data.users === 'object' ? data : { version: 1, users: {} };
  }

  find(username) {
    if (!this.file) return null;
    return this.read().users[String(username).toLowerCase()] || null;
  }

  upsert(user) {
    if (!this.file || !user?.username || !user?.password_hash) return false;
    const data = this.read();
    const key = String(user.username).toLowerCase();
    data.version = 1;
    data.updatedAt = new Date().toISOString();
    data.users[key] = {
      username: user.username,
      password_hash: user.password_hash,
      created_at: user.created_at || new Date().toISOString(),
    };
    try {
      writeJsonAtomic(this.file, data);
      return true;
    } catch (error) {
      this.logger?.warn('accounts', 'Cloud account sync failed', error);
      return false;
    }
  }
}

module.exports = { CloudAccounts };

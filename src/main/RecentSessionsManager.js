'use strict';

const { readJson, writeJsonAtomic } = require('./Util');

const PROVIDERS = new Set(['vibelauncher', 'elyby', 'microsoft']);

class RecentSessionsManager {
  constructor({ paths }) {
    this.file = paths.recentSessionsFile();
  }

  list() {
    const records = readJson(this.file, []);
    if (!Array.isArray(records)) return [];
    return records.filter((record) => PROVIDERS.has(record?.provider)
      && typeof record.username === 'string'
      && (typeof record.id === 'string' || typeof record.id === 'number'));
  }

  record(user) {
    if (!user || !PROVIDERS.has(user.provider) || typeof user.username !== 'string'
        || (typeof user.id !== 'string' && typeof user.id !== 'number')) {
      return false;
    }
    const entry = {
      id: user.id,
      username: user.username,
      uuid: typeof user.uuid === 'string' ? user.uuid : null,
      provider: user.provider,
      lastLoginAt: new Date().toISOString(),
    };
    const key = `${entry.provider}:${entry.uuid || entry.id}`;
    const records = this.list().filter((item) => `${item.provider}:${item.uuid || item.id}` !== key);
    records.unshift(entry);
    writeJsonAtomic(this.file, records.slice(0, 10));
    return true;
  }
}

module.exports = { RecentSessionsManager };

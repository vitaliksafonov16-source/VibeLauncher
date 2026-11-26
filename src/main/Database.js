'use strict';

const { DatabaseSync } = require('node:sqlite');
const { ensureDir } = require('./Util');
const path = require('node:path');

class Database {
  constructor(file, logger) {
    ensureDir(path.dirname(file));
    this.file = file;
    this.logger = logger;
    this.db = new DatabaseSync(file);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.db.exec('PRAGMA busy_timeout = 5000;');
    this.migrate();
  }

  migrate() {
    const version = this.db.prepare('PRAGMA user_version').get().user_version;
    if (version < 1) {
      this.db.exec(`
        CREATE TABLE IF NOT EXISTS users (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          username TEXT NOT NULL COLLATE NOCASE UNIQUE,
          password_hash TEXT NOT NULL,
          created_at TEXT NOT NULL,
          last_login_at TEXT
        );

        CREATE TABLE IF NOT EXISTS sessions (
          token_hash TEXT PRIMARY KEY,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          created_at TEXT NOT NULL,
          expires_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS settings (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS installed_versions (
          version_id TEXT NOT NULL,
          game_dir TEXT NOT NULL,
          installed_at TEXT NOT NULL,
          verified_at TEXT,
          java_major INTEGER,
          record_json TEXT,
          PRIMARY KEY (version_id, game_dir)
        );

        CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

        PRAGMA user_version = 1;
      `);
      this.logger?.info('database', `Initialized SQLite schema at ${this.file}`);
    }
  }

  get(sql, ...params) {
    const row = this.db.prepare(sql).get(...params);
    return row === undefined ? undefined : { ...row };
  }

  all(sql, ...params) {
    return this.db.prepare(sql).all(...params).map((row) => ({ ...row }));
  }

  run(sql, ...params) {
    return this.db.prepare(sql).run(...params);
  }

  exec(sql) {
    this.db.exec(sql);
  }

  transaction(fn) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      try { this.db.exec('ROLLBACK'); } catch {}
      throw error;
    }
  }

  close() {
    try { this.db.close(); } catch {}
  }
}

module.exports = { Database };

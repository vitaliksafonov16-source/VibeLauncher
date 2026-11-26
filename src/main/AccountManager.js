'use strict';

const fs = require('node:fs');
const { BearPassVault } = require('./BearPassVault');
const { hashPassword, verifyPassword } = require('./PasswordHash');
const { randomToken, sha1Text, writeJsonAtomic } = require('./Util');

const SESSION_DAYS = 30;

class AccountError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'AccountError';
    this.code = code;
  }
}

function normalizeUsername(value) {
  return String(value || '').trim();
}

function validateUsername(username) {
  if (username.length < 3 || username.length > 16) {
    throw new AccountError('INVALID_USERNAME', 'Логин должен содержать от 3 до 16 символов.');
  }
  if (!/^[A-Za-z0-9_]+$/.test(username)) {
    throw new AccountError('INVALID_USERNAME', 'Логин может содержать только латинские буквы, цифры и _.');
  }
}

function validatePassword(password) {
  if (typeof password !== 'string' || password.length < 6) {
    throw new AccountError('INVALID_PASSWORD', 'Пароль должен содержать минимум 6 символов.');
  }
  if (password.length > 128) {
    throw new AccountError('INVALID_PASSWORD', 'Пароль слишком длинный (максимум 128 символов).');
  }
}

class AccountManager {
  constructor({ db, paths, logger, cloudAccounts }) {
    this.db = db;
    this.paths = paths;
    this.logger = logger;
    this.cloudAccounts = cloudAccounts || null;
    this.bearPassVault = new BearPassVault({ paths, logger });
    this.activeUser = null;
    this.cleanupSessions();
  }

  cleanupSessions() {
    const now = new Date().toISOString();
    try {
      this.db.run('DELETE FROM sessions WHERE expires_at <= ?', now);
    } catch (error) {
      this.logger?.warn('accounts', 'Session cleanup failed', error);
    }
  }

  publicUser(row) {
    if (!row) return null;
    return {
      id: row.id,
      username: row.username,
      createdAt: row.created_at,
      lastLoginAt: row.last_login_at,
      type: 'vibelauncher',
      provider: 'vibelauncher',
      licensed: false,
    };
  }

  async register({ username, password }) {
    username = normalizeUsername(username);
    validateUsername(username);
    validatePassword(password);
    const existing = this.db.get('SELECT id FROM users WHERE username = ? COLLATE NOCASE', username);
    if (existing) {
      throw new AccountError('USERNAME_TAKEN', 'Этот логин уже занят.');
    }
    const passwordHash = await hashPassword(password);
    if (this.cloudAccounts?.find(username)) {
      throw new AccountError('USERNAME_TAKEN', 'Этот логин уже зарегистрирован в облаке. Войдите с паролем.');
    }
    const now = new Date().toISOString();
    let result;
    try {
      result = this.db.run(
        'INSERT INTO users (username, password_hash, created_at, last_login_at) VALUES (?, ?, ?, ?)',
        username,
        passwordHash,
        now,
        now,
      );
    } catch (error) {
      if (String(error.message || '').includes('UNIQUE')) {
        throw new AccountError('USERNAME_TAKEN', 'Этот логин уже занят.');
      }
      throw error;
    }
    const user = this.db.get('SELECT * FROM users WHERE id = ?', Number(result.lastInsertRowid));
    this.logger?.info('accounts', `Registered local account "${user.username}" (#${user.id})`);
    try {
      await this.bearPassVault.store({ username: user.username, password, nickname: user.username, provider: 'vibelauncher' });
    } catch (error) {
      this.logger?.warn('accounts', 'Could not persist BearPass credential record', error);
    }
    try {
      this.cloudAccounts?.upsert({ username: user.username, password_hash: user.password_hash, created_at: user.created_at });
    } catch (error) {
      this.logger?.warn('accounts', 'Could not sync cloud account', error);
    }
    await this.createSession(user);
    return this.publicUser(user);
  }

  async login({ username, password }) {
    username = normalizeUsername(username);
    validateUsername(username);
    if (typeof password !== 'string' || password.length === 0) {
      throw new AccountError('INVALID_CREDENTIALS', 'Введите логин и пароль.');
    }
    let user = this.db.get('SELECT * FROM users WHERE username = ? COLLATE NOCASE', username);
    if (!user && this.cloudAccounts) {
      const cloud = this.cloudAccounts.find(username);
      if (cloud && await verifyPassword(password, cloud.password_hash)) {
        const now = new Date().toISOString();
        const result = this.db.run(
          'INSERT INTO users (username, password_hash, created_at, last_login_at) VALUES (?, ?, ?, ?)',
          cloud.username,
          cloud.password_hash,
          cloud.created_at || now,
          now,
        );
        user = this.db.get('SELECT * FROM users WHERE id = ?', Number(result.lastInsertRowid));
        this.logger?.info('accounts', `Restored cloud account "${cloud.username}"`);
      }
    }
    if (!user) {
      throw new AccountError('INVALID_CREDENTIALS', 'Неверный логин или пароль.');
    }
    const ok = await verifyPassword(password, user.password_hash);
    if (!ok) {
      this.logger?.warn('accounts', `Failed login for "${username}"`);
      throw new AccountError('INVALID_CREDENTIALS', 'Неверный логин или пароль.');
    }
    const now = new Date().toISOString();
    this.db.run('UPDATE users SET last_login_at = ? WHERE id = ?', now, user.id);
    user.last_login_at = now;
    this.logger?.info('accounts', `Signed in local account "${user.username}" (#${user.id})`);
    try {
      await this.bearPassVault.store({ username: user.username, password, nickname: user.username, provider: 'vibelauncher' });
    } catch (error) {
      this.logger?.warn('accounts', 'Could not persist BearPass credential record', error);
    }
    try {
      this.cloudAccounts?.upsert({ username: user.username, password_hash: user.password_hash, created_at: user.created_at });
    } catch (error) {
      this.logger?.warn('accounts', 'Could not sync cloud account', error);
    }
    await this.createSession(user);
    return this.publicUser(user);
  }

  async createSession(user) {
    const token = randomToken(32);
    const tokenHash = sha1Text(token);
    const now = new Date();
    const expires = new Date(now.getTime() + SESSION_DAYS * 86400_000);
    this.db.run(
      'INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)',
      tokenHash,
      user.id,
      now.toISOString(),
      expires.toISOString(),
    );
    writeJsonAtomic(this.paths.sessionFile(), {
      token,
      userId: user.id,
      createdAt: now.toISOString(),
      expiresAt: expires.toISOString(),
    });
    try { fs.chmodSync(this.paths.sessionFile(), 0o600); } catch {}
    this.activeUser = this.publicUser(user);
    return this.activeUser;
  }

  async restore() {
    this.cleanupSessions();
    let data;
    try {
      data = JSON.parse(fs.readFileSync(this.paths.sessionFile(), 'utf8'));
    } catch {
      this.activeUser = null;
      return null;
    }
    if (!data || typeof data.token !== 'string') {
      this.clearSessionFile();
      return null;
    }
    const tokenHash = sha1Text(data.token);
    const session = this.db.get(
      `SELECT s.token_hash, s.expires_at, u.*
       FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`,
      tokenHash,
    );
    if (!session || session.expires_at <= new Date().toISOString() || session.id !== data.userId) {
      this.clearSessionFile();
      this.db.run('DELETE FROM sessions WHERE token_hash = ?', tokenHash);
      this.activeUser = null;
      return null;
    }
    this.activeUser = this.publicUser(session);
    this.logger?.info('accounts', `Restored session for "${session.username}"`);
    return this.activeUser;
  }

  async logout() {
    let token;
    try {
      token = JSON.parse(fs.readFileSync(this.paths.sessionFile(), 'utf8')).token;
    } catch {}
    if (token) {
      this.db.run('DELETE FROM sessions WHERE token_hash = ?', sha1Text(token));
    }
    this.clearSessionFile();
    this.activeUser = null;
    this.logger?.info('accounts', 'Signed out');
    return { ok: true };
  }

  clearSessionFile() {
    try { fs.rmSync(this.paths.sessionFile(), { force: true }); } catch {}
  }

  listUsers() {
    return this.db.all('SELECT id, username, created_at, last_login_at FROM users ORDER BY username COLLATE NOCASE')
      .map((row) => this.publicUser(row));
  }

  getActiveUser() {
    return this.activeUser;
  }

  requireActiveUser() {
    if (!this.activeUser) throw new AccountError('NOT_AUTHENTICATED', 'Сначала войдите в аккаунт VibeLauncher.');
    return this.activeUser;
  }
}

module.exports = { AccountManager, AccountError };

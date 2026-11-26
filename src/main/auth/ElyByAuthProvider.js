'use strict';

const fs = require('node:fs');
const crypto = require('node:crypto');
const { AuthProvider, AuthProviderError } = require('./AuthProvider');
const { readJson, writeJsonAtomic } = require('../Util');

const AUTH_BASE = 'https://authserver.ely.by';
const SESSION_DAYS = 30;

function dashedUuid(value) {
  const clean = String(value || '').replace(/-/g, '').toLowerCase();
  if (!/^[0-9a-f]{32}$/.test(clean)) {
    throw new AuthProviderError('ELYBY_PROFILE', 'Ely.by вернул некорректный UUID профиля.');
  }
  return `${clean.slice(0, 8)}-${clean.slice(8, 12)}-${clean.slice(12, 16)}-${clean.slice(16, 20)}-${clean.slice(20)}`;
}

class ElyByAuthProvider extends AuthProvider {
  constructor({ paths, http, logger, accounts }) {
    super({
      id: 'elyby',
      displayName: 'Ely.by',
      kind: 'elyby',
      licensed: false,
      available: true,
      reason: null,
    });
    this.paths = paths;
    this.http = http;
    this.logger = logger;
    this.accounts = accounts;
    this.active = null;
    this.accessToken = null;
    this.clientToken = null;
    this.refreshPromise = null;
  }

  sessionFile() {
    return this.paths.elybySessionFile();
  }

  publicUser(uuid, username, createdAt, lastLoginAt) {
    return {
      id: `elyby:${uuid}`,
      username,
      uuid,
      type: 'elyby',
      provider: 'elyby',
      licensed: false,
      createdAt,
      lastLoginAt,
    };
  }

  async post(endpoint, payload) {
    let response;
    try {
      response = await this.http.fetch(`${AUTH_BASE}${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        body: JSON.stringify(payload),
        timeoutMs: 20000,
      });
    } catch (error) {
      throw new AuthProviderError('ELYBY_UNAVAILABLE', `Не удалось связаться с Ely.by: ${error.message}`);
    }
    const text = await response.text();
    let data = null;
    if (text.trim()) {
      try {
        data = JSON.parse(text);
      } catch {
        throw new AuthProviderError('ELYBY_RESPONSE', 'Ely.by вернул некорректный ответ.');
      }
    }
    if (!response.ok) {
      const raw = data?.errorMessage || data?.error || `HTTP ${response.status}`;
      if (/two factor|2fa/i.test(raw)) {
        throw new AuthProviderError('ELYBY_2FA', 'Включена двухфакторная защита Ely.by. Введите пароль в виде «пароль:код».');
      }
      if (/invalid credentials|invalid email or password/i.test(raw)) {
        throw new AuthProviderError('ELYBY_CREDENTIALS', 'Неверный ник/e-mail или пароль Ely.by.');
      }
      if (/token expired|invalid token/i.test(raw)) {
        throw new AuthProviderError('ELYBY_TOKEN_EXPIRED', 'Сессия Ely.by истекла. Войдите снова.');
      }
      throw new AuthProviderError(data?.error || 'ELYBY_ERROR', raw);
    }
    return data;
  }

  async login({ username, password }) {
    const login = String(username || '').trim();
    if (!login || typeof password !== 'string' || !password) {
      throw new AuthProviderError('ELYBY_CREDENTIALS', 'Введите ник/e-mail и пароль Ely.by.');
    }
    const clientToken = crypto.randomUUID();
    const data = await this.post('/auth/authenticate', {
      username: login,
      password,
      clientToken,
      requestUser: true,
    });
    const profile = data?.selectedProfile || data?.availableProfiles?.[0];
    if (!profile?.id || !profile?.name || !data?.accessToken) {
      throw new AuthProviderError('ELYBY_PROFILE', 'Ely.by не вернул игровой профиль. Проверьте аккаунт.');
    }
    const now = new Date().toISOString();
    const uuid = dashedUuid(profile.id);
    await this.accounts.logout().catch(() => {});
    this.accessToken = data.accessToken;
    this.clientToken = data.clientToken || clientToken;
    this.active = this.publicUser(uuid, profile.name, now, now);
    this.writeSession();
    this.logger?.info('elyby', `Signed in Ely.by account "${profile.name}"`);
    return this.active;
  }

  async restore() {
    if (this.active) return this.active;
    if (this.accounts.getActiveUser()) return null;
    let saved;
    try {
      saved = readJson(this.sessionFile(), null);
    } catch {
      this.clearSession();
      return null;
    }
    if (!saved?.accessToken || !saved?.clientToken || !saved?.uuid || !saved?.username) return null;
    if (saved.provider && saved.provider !== 'elyby') return null;
    const now = new Date().toISOString();
    this.accessToken = saved.accessToken;
    this.clientToken = saved.clientToken;
    this.active = this.publicUser(saved.uuid, saved.username, saved.createdAt || now, now);
    this.logger?.info('elyby', `Loaded saved Ely.by session for "${this.active.username}"`);
    this.refreshInBackground();
    return this.active;
  }

  async refreshInBackground() {
    if (this.refreshPromise || !this.active || !this.accessToken || !this.clientToken) return this.refreshPromise;
    this.refreshPromise = (async () => {
      const saved = this.getLaunchAccount();
      try {
        const data = await this.post('/auth/refresh', {
          accessToken: saved.accessToken,
          clientToken: saved.clientToken,
          requestUser: true,
        });
        const profile = data?.selectedProfile || saved;
        if (!this.active || this.accessToken !== saved.accessToken) return;
        this.accessToken = data?.accessToken || saved.accessToken;
        this.clientToken = data?.clientToken || saved.clientToken;
        this.active = this.publicUser(dashedUuid(profile.id || saved.uuid), profile.name || saved.username, saved.createdAt, new Date().toISOString());
        this.writeSession();
        this.logger?.info('elyby', `Refreshed Ely.by session for "${this.active.username}"`);
      } catch (error) {
        this.logger?.warn('elyby', `Ely.by token refresh failed: ${error.message}`);
        if (error.code === 'ELYBY_TOKEN_EXPIRED') {
          this.clearSession();
          this.active = null;
          this.accessToken = null;
          this.clientToken = null;
        }
      }
    })().finally(() => { this.refreshPromise = null; });
    return this.refreshPromise;
  }

  async logout() {
    const accessToken = this.accessToken;
    const clientToken = this.clientToken;
    this.active = null;
    this.accessToken = null;
    this.clientToken = null;
    this.clearSession();
    if (accessToken && clientToken) {
      try {
        await this.post('/auth/invalidate', { accessToken, clientToken });
      } catch (error) {
        this.logger?.warn('elyby', `Ely.by token invalidation failed: ${error.message}`);
      }
    }
    return { ok: true };
  }

  writeSession() {
    if (!this.active || !this.accessToken || !this.clientToken) return;
    const now = new Date();
    const expires = new Date(now.getTime() + SESSION_DAYS * 86400_000);
    const file = this.sessionFile();
    writeJsonAtomic(file, {
      provider: 'elyby',
      username: this.active.username,
      uuid: this.active.uuid,
      accessToken: this.accessToken,
      clientToken: this.clientToken,
      createdAt: this.active.createdAt || now.toISOString(),
      lastLoginAt: now.toISOString(),
      expiresAt: expires.toISOString(),
    });
    try { fs.chmodSync(file, 0o600); } catch {}
  }

  clearSession() {
    try { fs.rmSync(this.sessionFile(), { force: true }); } catch {}
  }

  getActiveUser() {
    return this.active;
  }

  getSavedPublicUser() {
    try {
      const saved = readJson(this.sessionFile(), null);
      if (!saved?.uuid || !saved?.username) return null;
      return this.publicUser(saved.uuid, saved.username, saved.createdAt, saved.lastLoginAt);
    } catch (error) {
      if (error.code !== 'ENOENT') this.logger?.warn('elyby', 'Could not read saved account summary.');
      return null;
    }
  }

  getLaunchAccount() {
    if (!this.active) return null;
    return {
      ...this.active,
      accessToken: this.accessToken,
      clientToken: this.clientToken,
    };
  }

  authenticate(credentials) {
    return this.login(credentials || {});
  }

  register() {
    throw new AuthProviderError('NOT_SUPPORTED', 'Ely.by не поддерживает регистрацию из лаунчера.');
  }
}

module.exports = { ElyByAuthProvider };

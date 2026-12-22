'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { AuthProvider, AuthProviderError } = require('./AuthProvider');
const { AUTH_PROTOCOL, normalizeAuthUrl, parseAuthUrl } = require('./AuthProtocol');

const CLIENT_ID = '1169d87d-0ba9-4adb-bedc-38bc35d394ce';
const REDIRECT_URI = `${AUTH_PROTOCOL}://auth`;
const SCOPES = ['XboxLive.signin', 'offline_access'];
const CALLBACK_TIMEOUT_MS = 5 * 60 * 1000;
const PROFILE_URL = 'https://api.minecraftservices.com/minecraft/profile';
const ENTITLEMENTS_URL = 'https://api.minecraftservices.com/entitlements/mcstore';
const SAFE_MINECRAFT_ERROR_CODES = new Set([
  'InvalidRequest',
  'InvalidToken',
  'InvalidUserToken',
  'InvalidCredentials',
  'InvalidRelyingParty',
  'InvalidSandbox',
  'InvalidIdentityToken',
  'InvalidXboxToken',
  'InvalidXstsToken',
  'XboxAccountNotFound',
  'MinecraftProfileNotFound',
  'BadRequest',
  'Unauthorized',
  'Forbidden',
  'ForbiddenOperationException',
  'UnauthorizedOperationException',
  'NotFound',
  'Conflict',
  'TooManyRequests',
  'InternalServerError',
  'ServiceUnavailable',
]);

function providerError(code, message, diagnostic = null) {
  const error = new AuthProviderError(code, message);
  if (diagnostic) error.diagnostic = diagnostic;
  return error;
}

function decodeJwtPayload(token) {
  try {
    return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
  } catch {
    return {};
  }
}

function dashedUuid(value) {
  const clean = String(value || '').replace(/-/g, '').toLowerCase();
  if (!/^[0-9a-f]{32}$/.test(clean)) return null;
  return `${clean.slice(0, 8)}-${clean.slice(8, 12)}-${clean.slice(12, 16)}-${clean.slice(16, 20)}-${clean.slice(20)}`;
}

function collectRequestSecrets(value, key = '', secrets = []) {
  if (typeof value === 'string' && /(token|ticket|secret|cookie|authorization|credential)/i.test(key)) {
    if (value) secrets.push(value);
  } else if (Array.isArray(value)) {
    for (const item of value) collectRequestSecrets(item, key, secrets);
  } else if (value && typeof value === 'object') {
    for (const [childKey, childValue] of Object.entries(value)) {
      collectRequestSecrets(childValue, childKey, secrets);
    }
  }
  return secrets;
}

function sanitizeServerMessage(value, secrets = []) {
  if (typeof value !== 'string') return '';
  let message = value;
  for (const secret of secrets) {
    if (secret.length > 0) message = message.split(secret).join('[скрыто]');
  }
  return message
    .replace(/\bBearer\s+[^\s"'<>]+/gi, 'Bearer [скрыто]')
    .replace(/\bXBL3\.0\s+x=[^;\s]+;[^\s"'<>]+/gi, 'XBL3.0 [скрыто]')
    .replace(/\b[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, '[скрытый токен]')
    .replace(/\b(access[_-]?token|refresh[_-]?token|identityToken|RpsTicket|authorization|cookie|set-cookie)\s*[:=]\s*[^,\s;"'}]+/gi, '$1=[скрыто]')
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[скрытый адрес]')
    .replace(/[\r\n\t]+/g, ' ')
    .slice(0, 320)
    .trim();
}

function minecraftServiceRejection(status, data, secrets = []) {
  const errorCode = [data?.errorCode, data?.errorType, data?.error]
    .find((value) => typeof value === 'string'
      && SAFE_MINECRAFT_ERROR_CODES.has(value)
      && /^[A-Za-z][A-Za-z0-9_.-]{0,63}$/.test(value));
  const rawServerMessage = data?.errorMessage || data?.message || data?.error_description
    || (typeof data?.error === 'string' && !SAFE_MINECRAFT_ERROR_CODES.has(data.error) ? data.error : null);
  const serverMessage = sanitizeServerMessage(
    rawServerMessage,
    secrets,
  );
  const details = [`HTTP ${status}`];
  if (errorCode) details.push(`код сервера: ${errorCode}`);
  if (serverMessage) details.push(`сообщение сервера: «${serverMessage}»`);
  else details.push('без безопасного текстового сообщения в JSON');

  let hint = '';
  if (status === 400) hint = ' Проверьте формат Xbox/XSTS-запросов.';
  else if (status === 401) hint = ' Проверьте действительность Xbox/XSTS-авторизации и повторите вход.';
  else if (status === 403) hint = ' Это отказ Minecraft Services, а не результат проверки лицензии.';
  else if (status === 429 || status >= 500) hint = ' Повторите попытку позже.';

  return {
    message: `Minecraft Services отклонил запрос (${details.join('; ')}).${hint}`,
    diagnostic: {
      stage: 'minecraft-services',
      httpStatus: status,
      errorCode: errorCode || null,
      errorMessage: serverMessage || null,
    },
  };
}

class MicrosoftAuthProvider extends AuthProvider {
  constructor({ paths, http, logger, safeStorage, shell, msalFactory, protocolReady = () => true, clientId = CLIENT_ID } = {}) {
    super({
      id: 'microsoft',
      displayName: 'Microsoft / Minecraft',
      kind: 'official',
      licensed: false,
      available: true,
      reason: null,
    });
    this.paths = paths;
    this.http = http;
    this.logger = logger;
    this.safeStorage = safeStorage;
    this.shell = shell;
    this.protocolReady = protocolReady;
    this.msalFactory = msalFactory || ((config) => {
      const { PublicClientApplication } = require('@azure/msal-node');
      return new PublicClientApplication(config);
    });
    this.clientId = clientId;
    this.application = null;
    this.cacheLoaded = false;
    this.active = null;
    this.launchAccount = null;
    this.homeAccountId = null;
    this.pending = null;
    this.authenticating = false;
    this.operationController = null;
    this.status = { stage: 'idle', message: '', busy: false };
    this.statusListener = null;
    this.secureStorageWarningShown = false;
  }

  sessionFile() {
    return this.paths.microsoftSessionFile();
  }

  pendingAuthFile() {
    if (typeof this.paths?.microsoftPendingFile === 'function') return this.paths.microsoftPendingFile();
    return path.join(path.dirname(this.sessionFile()), 'microsoft-pending.json');
  }

  savePendingAuth(data) {
    try {
      const file = this.pendingAuthFile();
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify(data), { mode: 0o600 });
      try { fs.chmodSync(file, 0o600); } catch {}
    } catch (error) {
      this.logger?.warn('microsoft', `Could not persist pending sign-in: ${error.message}`);
    }
  }

  loadPendingAuth() {
    try {
      const data = JSON.parse(fs.readFileSync(this.pendingAuthFile(), 'utf8'));
      if (!data || typeof data.state !== 'string' || typeof data.verifier !== 'string') return null;
      const createdAt = Number(data.createdAt) || 0;
      if (!createdAt || Date.now() - createdAt > CALLBACK_TIMEOUT_MS) {
        this.clearPendingAuth();
        return null;
      }
      return data;
    } catch {
      return null;
    }
  }

  clearPendingAuth() {
    try { fs.rmSync(this.pendingAuthFile(), { force: true }); } catch {}
  }

  setStatusListener(listener) {
    this.statusListener = typeof listener === 'function' ? listener : null;
  }

  publish(stage, message, busy = true) {
    this.status = { stage, message, busy };
    try { this.statusListener?.({ ...this.status }); } catch {}
  }

  getPublicState() {
    return { user: this.active, status: { ...this.status } };
  }

  getActiveUser() {
    return this.active;
  }

  getSavedPublicUser() {
    if (!this.savedProfile) {
      try {
        this.readRecord();
      } catch {
        return null;
      }
    }
    return this.savedProfile?.uuid && this.savedProfile?.username
      ? this.publicUser(this.savedProfile, this.savedProfile.createdAt)
      : null;
  }

  async applySkin(image, variant = 'classic') {
    if (!this.active || !Buffer.isBuffer(image) || !['classic', 'slim'].includes(variant)) {
      throw providerError('MS_SKIN_AUTH_REQUIRED', 'Для установки скина войдите в Microsoft-аккаунт.');
    }
    const account = await this.getLaunchAccount();
    const form = new FormData();
    form.append('variant', variant);
    form.append('file', new Blob([image], { type: 'image/png' }), 'skin.png');
    let response;
    try {
      response = await this.http.fetch('https://api.minecraftservices.com/minecraft/profile/skins', {
        method: 'POST',
        timeoutMs: 30000,
        headers: { Authorization: `Bearer ${account.accessToken}`, Accept: 'application/json' },
        body: form,
      });
    } catch {
      throw providerError('MS_SKIN_NETWORK', 'Не удалось связаться с Minecraft Services. Проверьте подключение и повторите попытку.');
    }
    if (response.status === 401) {
      throw providerError('MS_TOKEN_EXPIRED', 'Токен Minecraft истёк. Повторите вход в Microsoft-аккаунт.');
    }
    if (!response.ok) {
      throw providerError('MS_SKIN_UPLOAD', `Minecraft Services отклонил скин (HTTP ${response.status}).`);
    }
    this.logger?.info('microsoft', `Uploaded Minecraft skin (${variant})`);
    return { applied: true };
  }

  async getSkinTexture() {
    if (this.skinTextureCache && Date.now() - this.skinTextureCache.at < 10 * 60 * 1000) return this.skinTextureCache.value;
    try {
      const account = await this.getLaunchAccount();
      const response = await this.http.fetch(PROFILE_URL, {
        timeoutMs: 15000,
        headers: { Authorization: `Bearer ${account.accessToken}`, Accept: 'application/json' },
      });
      if (!response.ok) return null;
      const data = await response.json();
      const url = Array.isArray(data?.skins) ? data.skins[0]?.url : null;
      if (!url) return null;
      const image = await this.http.fetch(url, { timeoutMs: 15000, headers: { Accept: 'image/png' } });
      if (!image.ok) return null;
      const bytes = Buffer.from(await image.arrayBuffer());
      if (bytes.length < 24 || bytes.toString('ascii', 12, 16) !== 'IHDR') return null;
      const value = { bytes, width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
      this.skinTextureCache = { at: Date.now(), value };
      return value;
    } catch {
      return null;
    }
  }

  storageAvailable() {
    return Boolean(this.safeStorage?.isEncryptionAvailable?.());
  }

  protectedProfile(profile) {
    return {
      uuid: profile.uuid,
      username: profile.username,
      xuid: profile.xuid,
      licensed: true,
      lastLoginAt: profile.lastLoginAt,
      minecraftAccessToken: profile.accessToken,
    };
  }

  readRecord() {
    if (!this.storageAvailable()) {
      if (!this.secureStorageWarningShown) {
        this.logger?.warn('microsoft', 'Encrypted session storage is unavailable; Microsoft session will not be persisted.');
        this.secureStorageWarningShown = true;
      }
      return null;
    }
    try {
      const encrypted = fs.readFileSync(this.sessionFile());
      const record = JSON.parse(this.safeStorage.decryptString(encrypted));
      if (record?.schema !== 1 || record.provider !== 'microsoft' || typeof record.cache !== 'string') {
        throw new Error('Unsupported Microsoft session format.');
      }
      this.homeAccountId = record.homeAccountId || null;
      this.savedProfile = record.profile || null;
      return record;
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw providerError('MS_SESSION_READ', 'Не удалось прочитать защищённую сессию Microsoft. Повторите вход.');
    }
  }

  persistCache(cache) {
    if (!this.storageAvailable()) return;
    const record = {
      schema: 1,
      provider: 'microsoft',
      cache,
      homeAccountId: this.homeAccountId,
      profile: this.savedProfile || null,
    };
    const encrypted = this.safeStorage.encryptString(JSON.stringify(record));
    const temp = `${this.sessionFile()}.tmp-${process.pid}-${crypto.randomBytes(4).toString('hex')}`;
    fs.writeFileSync(temp, encrypted);
    try { fs.chmodSync(temp, 0o600); } catch {}
    fs.renameSync(temp, this.sessionFile());
    try { fs.chmodSync(this.sessionFile(), 0o600); } catch {}
  }

  getApplication() {
    if (!this.application) {
      this.application = this.msalFactory({
        auth: {
          clientId: this.clientId,
          authority: 'https://login.microsoftonline.com/consumers',
        },
        cache: {
          cachePlugin: {
            beforeCacheAccess: async (context) => {
              if (this.cacheLoaded) return;
              this.cacheLoaded = true;
              const record = this.readRecord();
              if (record) await context.tokenCache.deserialize(record.cache);
            },
            afterCacheAccess: async (context) => {
              if (context.cacheHasChanged) this.persistCache(context.tokenCache.serialize());
            },
          },
        },
        system: {
          loggerOptions: {
            piiLoggingEnabled: false,
            loggerCallback: () => {},
          },
        },
      });
    }
    return this.application;
  }

  publicUser(profile, createdAt = new Date().toISOString()) {
    return {
      id: `microsoft:${profile.uuid}`,
      username: profile.username,
      uuid: profile.uuid,
      xuid: profile.xuid,
      type: 'msa',
      provider: 'microsoft',
      licensed: true,
      createdAt,
      lastLoginAt: profile.lastLoginAt || new Date().toISOString(),
    };
  }

  async waitForCallback() {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pending) this.pending = null;
        reject(providerError('MS_AUTH_TIMEOUT', 'Время ожидания ответа Microsoft истекло. Попробуйте войти снова.'));
      }, CALLBACK_TIMEOUT_MS);
      this.pending = {
        state: this.pendingState,
        resolve: (value) => {
          clearTimeout(timer);
          this.pending = null;
          resolve(value);
        },
        reject: (error) => {
          clearTimeout(timer);
          this.pending = null;
          reject(error);
        },
      };
      if (this.operationController?.signal.aborted) {
        this.pending.reject(providerError('MS_AUTH_CANCELLED', 'Вход Microsoft отменён.'));
      }
    });
  }

  handleRedirectUrl(rawUrl) {
    if (!this.pending || typeof rawUrl !== 'string') return false;
    const url = parseAuthUrl(rawUrl);
    if (!url) return false;
    const params = new URLSearchParams(url.search);
    const returnedState = params.get('state');
    if (!returnedState || returnedState !== this.pending.state) {
      this.pending.reject(providerError('MS_INVALID_STATE', 'Ответ Microsoft не прошёл проверку безопасности.'));
      return true;
    }
    const oauthError = params.get('error');
    if (oauthError) {
      const description = params.get('error_description') || '';
      const cancelled = oauthError === 'access_denied' || /cancel|declin/i.test(description);
      this.pending.reject(providerError(
        cancelled ? 'MS_AUTH_CANCELLED' : 'MS_OAUTH_ERROR',
        cancelled ? 'Вход Microsoft отменён.' : `Microsoft отклонил авторизацию (${oauthError}).`,
      ));
      return true;
    }
    const code = params.get('code');
    if (!code) {
      this.pending.reject(providerError('MS_OAUTH_ERROR', 'Microsoft не вернул код авторизации.'));
      return true;
    }
    this.pending.resolve({ code, state: returnedState });
    return true;
  }

  submitRedirectUrl(rawUrl) {
    if (!this.pending) {
      throw providerError('MS_AUTH_NOT_PENDING', 'Вход Microsoft сейчас не ожидает подтверждения. Нажмите «Войти через Microsoft» заново.');
    }
    const normalized = normalizeAuthUrl(rawUrl);
    if (!normalized) {
      throw providerError(
        'MS_OAUTH_LINK',
        `Это не ссылка возврата Microsoft. Скопируйте адрес из адресной строки браузера, начинающийся с ${AUTH_PROTOCOL}://auth`,
      );
    }
    if (!this.handleRedirectUrl(normalized)) {
      throw providerError('MS_OAUTH_LINK', 'Не удалось распознать ссылку возврата Microsoft. Скопируйте полный адрес из адресной строки браузера.');
    }
    return { accepted: true };
  }

  cancel() {
    if (!this.pending && !this.authenticating) return { cancelled: false };
    this.operationController?.abort();
    this.pending?.reject(providerError('MS_AUTH_CANCELLED', 'Вход Microsoft отменён.'));
    this.publish('cancelled', 'Вход отменён.', false);
    return { cancelled: true };
  }

  throwIfCancelled() {
    if (this.operationController?.signal.aborted) {
      throw providerError('MS_AUTH_CANCELLED', 'Вход Microsoft отменён.');
    }
  }

  async authorizeMicrosoft(onProgress) {
    // Never block the browser sign-in when the custom URI handler could not be
    // registered: the callback can still be pasted from the browser address
    // bar, and cold-start callbacks are completed from the persisted PKCE
    // state.
    let protocolAvailable = false;
    try {
      protocolAvailable = Boolean(this.protocolReady());
    } catch (error) {
      this.logger?.warn('microsoft', `Could not verify auth URI handler: ${error.message}`);
    }
    if (!protocolAvailable) {
      this.logger?.warn('microsoft', 'Auth URI handler is not registered; manual callback link will be required');
    }
    const application = this.getApplication();
    const verifier = crypto.randomBytes(32).toString('base64url');
    const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
    const state = crypto.randomBytes(24).toString('base64url');
    const nonce = crypto.randomBytes(24).toString('base64url');
    this.pendingState = state;
    this.savePendingAuth({ state, verifier, nonce, createdAt: Date.now() });
    this.publish('microsoft-oauth', 'Microsoft OAuth: подключение…');
    onProgress?.(this.status);
    const authUrl = await application.getAuthCodeUrl({
      scopes: SCOPES,
      redirectUri: REDIRECT_URI,
      state,
      nonce,
      codeChallenge: challenge,
      codeChallengeMethod: 'S256',
      prompt: 'select_account',
    });
    this.throwIfCancelled();
    this.publish(
      'microsoft-oauth',
      protocolAvailable
        ? 'Microsoft OAuth: ожидание входа в браузере…'
        : 'Microsoft OAuth: ожидание входа в браузере… Если браузер не вернул вас в лаунчер, скопируйте ссылку из адресной строки браузера в поле ниже.',
    );
    onProgress?.(this.status);
    const callbackPromise = this.waitForCallback();
    try {
      await this.shell.openExternal(authUrl);
    } catch {
      this.pending?.reject(providerError('MS_BROWSER', 'Не удалось открыть системный браузер для входа Microsoft.'));
      await callbackPromise.catch(() => {});
      throw providerError('MS_BROWSER', 'Не удалось открыть системный браузер для входа Microsoft.');
    }
    const callback = await callbackPromise;
    this.throwIfCancelled();
    this.publish('microsoft-oauth', 'Microsoft OAuth: обмен кода авторизации…');
    onProgress?.(this.status);
    let result;
    try {
      result = await application.acquireTokenByCode({
        code: callback.code,
        scopes: SCOPES,
        redirectUri: REDIRECT_URI,
        codeVerifier: verifier,
        state,
      }, {
        code: callback.code,
        state: callback.state,
        nonce,
      });
    } catch (error) {
      const codeName = error?.errorCode || '';
      if (/cancel|user.*abort/i.test(codeName)) {
        throw providerError('MS_AUTH_CANCELLED', 'Вход Microsoft отменён.');
      }
      this.throwIfCancelled();
      throw providerError('MS_OAUTH_ERROR', 'Не удалось завершить авторизацию Microsoft. Попробуйте войти снова.');
    }
    if (!result?.accessToken || !result.account?.homeAccountId) {
      throw providerError('MS_OAUTH_ERROR', 'Microsoft не вернул действительный токен доступа.');
    }
    this.homeAccountId = result.account.homeAccountId;
    return { account: result.account, accessToken: result.accessToken };
  }

  async getMicrosoftAccessToken(account) {
    const application = this.getApplication();
    try {
      const result = await application.acquireTokenSilent({ account, scopes: SCOPES });
      if (!result?.accessToken) throw new Error('Missing access token');
      return result.accessToken;
    } catch {
      throw providerError('MS_AUTH_REQUIRED', 'Сессия Microsoft истекла. Войдите в аккаунт снова.');
    }
  }

  async requestJson(url, { method = 'GET', body, accessToken, headers = {}, signal, timeoutMs = 20000 } = {}) {
    let response;
    let text;
    const requestController = new AbortController();
    const timeout = setTimeout(
      () => requestController.abort(new Error(`Timeout after ${timeoutMs} ms`)),
      timeoutMs,
    );
    const onAbort = () => requestController.abort(signal.reason);
    if (signal?.aborted) onAbort();
    else signal?.addEventListener('abort', onAbort, { once: true });
    try {
      if (requestController.signal.aborted) {
        if (signal?.aborted) throw providerError('MS_AUTH_CANCELLED', 'Вход Microsoft отменён.');
        throw providerError('MS_NETWORK_TIMEOUT', 'Сервер авторизации не ответил вовремя. Повторите попытку.');
      }
      response = await this.http.fetch(url, {
        method,
        timeoutMs: timeoutMs + 10000,
        signal: requestController.signal,
        headers: {
          Accept: 'application/json',
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
          ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
          ...headers,
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      text = await response.text();
    } catch {
      if (signal?.aborted) throw providerError('MS_AUTH_CANCELLED', 'Вход Microsoft отменён.');
      if (requestController.signal.aborted) {
        throw providerError('MS_NETWORK_TIMEOUT', 'Сервер авторизации не ответил вовремя. Повторите попытку.');
      }
      throw providerError('MS_NETWORK', 'Не удалось связаться с серверами авторизации. Проверьте подключение к интернету.');
    } finally {
      clearTimeout(timeout);
      signal?.removeEventListener('abort', onAbort);
    }
    let data = null;
    if (text.trim()) {
      try { data = JSON.parse(text); } catch {
        if (response.ok) {
          throw providerError('MS_INVALID_RESPONSE', 'Сервер авторизации вернул некорректный ответ.');
        }
      }
    }
    if (!response.ok) return { response, data };
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      throw providerError('MS_INVALID_RESPONSE', 'Сервер авторизации вернул пустой или некорректный ответ.');
    }
    return { response, data };
  }

  async xboxMinecraftLogin(microsoftToken, onProgress, { signal } = {}) {
    this.publish('xbox-live', 'Xbox Live: получение пользовательского токена…');
    onProgress?.(this.status);
    const xbox = await this.requestJson('https://user.auth.xboxlive.com/user/authenticate', {
      method: 'POST',
      body: {
        Properties: { AuthMethod: 'RPS', SiteName: 'user.auth.xboxlive.com', RpsTicket: `d=${microsoftToken}` },
        RelyingParty: 'http://auth.xboxlive.com',
        TokenType: 'JWT',
      },
      signal,
    });
    if (!xbox.response.ok) {
      const xboxCode = String(xbox.data?.XErr || xbox.data?.xerr || '');
      if (['2148916233', '2148916238'].includes(xboxCode)) {
        throw providerError('MS_NO_XBOX_PROFILE', 'У этого Microsoft-аккаунта нет доступного профиля Xbox.');
      }
      throw providerError('MS_XBOX_AUTH', 'Не удалось выполнить вход в Xbox Live.');
    }
    const xboxToken = xbox.data?.Token;
    const userHash = xbox.data?.DisplayClaims?.xui?.[0]?.uhs;
    if (typeof xboxToken !== 'string' || !xboxToken.trim()) {
      throw providerError('MS_XBOX_AUTH', 'Xbox Live вернул некорректный токен авторизации.');
    }
    if (typeof userHash !== 'string' || !userHash) {
      throw providerError('MS_NO_XBOX_PROFILE', 'Microsoft-аккаунт не содержит профиля Xbox Live.');
    }

    this.publish('xsts', 'XSTS: проверка прав Xbox Live (SandboxId RETAIL)…');
    onProgress?.(this.status);
    const xsts = await this.requestJson('https://xsts.auth.xboxlive.com/xsts/authorize', {
      method: 'POST',
      body: {
        Properties: { SandboxId: 'RETAIL', UserTokens: [xboxToken] },
        RelyingParty: 'rp://api.minecraftservices.com/',
        TokenType: 'JWT',
      },
      signal,
    });
    if (!xsts.response.ok) {
      const xstsCode = String(xsts.data?.XErr || xsts.data?.xerr || '');
      if (['2148916233', '2148916238'].includes(xstsCode)) {
        throw providerError('MS_NO_XBOX_PROFILE', 'Для этого Microsoft-аккаунта не настроен профиль Xbox.');
      }
      throw providerError('MS_XSTS', 'Xbox Live отклонил проверку XSTS. Проверьте возраст и настройки семейной безопасности аккаунта.');
    }
    const xstsToken = xsts.data?.Token;
    const claims = xsts.data?.DisplayClaims?.xui?.[0];
    if (typeof xstsToken !== 'string' || !xstsToken.trim()
        || typeof claims?.uhs !== 'string' || !claims.uhs) {
      throw providerError('MS_XSTS', 'Xbox Live вернул некорректный ответ XSTS.');
    }

    this.publish('minecraft-services', 'Minecraft Services: обмен XSTS-токена…');
    onProgress?.(this.status);
    const minecraft = await this.requestJson('https://api.minecraftservices.com/authentication/login_with_xbox', {
      method: 'POST',
      body: { identityToken: `XBL3.0 x=${claims.uhs};${xstsToken}` },
      signal,
    });
    if (!minecraft.response.ok) {
      const identityToken = `XBL3.0 x=${claims.uhs};${xstsToken}`;
      const requestSecrets = collectRequestSecrets({
        microsoftToken,
        xboxToken,
        xstsToken,
        identityToken,
      });
      const diagnostic = minecraftServiceRejection(minecraft.response.status, minecraft.data, requestSecrets);
      throw providerError('MS_MINECRAFT_AUTH', diagnostic.message, diagnostic.diagnostic);
    }
    if (typeof minecraft.data?.access_token !== 'string' || !minecraft.data.access_token.trim()) {
      throw providerError(
        'MS_MINECRAFT_AUTH',
        `Minecraft Services вернул некорректный ответ (HTTP ${minecraft.response.status}, отсутствует токен доступа).`,
      );
    }
    const minecraftToken = minecraft.data.access_token;

    this.publish('entitlements', 'Entitlements: проверка лицензии Minecraft Java Edition…');
    onProgress?.(this.status);
    const entitlements = await this.requestJson(ENTITLEMENTS_URL, { accessToken: minecraftToken, signal });
    if (entitlements.response.status === 401) {
      throw providerError('MS_TOKEN_EXPIRED', 'Токен Minecraft истёк во время проверки. Войдите снова.');
    }
    if (!entitlements.response.ok) {
      throw providerError('MS_ENTITLEMENTS', 'Не удалось проверить лицензию Minecraft.');
    }
    const hasMinecraftEntitlement = Array.isArray(entitlements.data.items)
      && entitlements.data.items.some((item) => item?.name === 'game_minecraft');
    if (!hasMinecraftEntitlement) {
      throw providerError('MS_NO_LICENSE', 'У этого аккаунта нет лицензии Minecraft Java Edition.');
    }

    this.publish('minecraft-profile', 'Minecraft Profile: получение игрового профиля…');
    onProgress?.(this.status);
    const profileResult = await this.requestJson(PROFILE_URL, { accessToken: minecraftToken, signal });
    if (profileResult.response.status === 401) {
      throw providerError('MS_TOKEN_EXPIRED', 'Токен Minecraft истёк. Войдите в аккаунт снова.');
    }
    if (profileResult.response.status === 404) {
      throw providerError('MS_NO_GAME_PROFILE', 'У этого аккаунта нет игрового профиля Minecraft Java Edition.');
    }
    if (!profileResult.response.ok) {
      throw providerError('MS_PROFILE', 'Не удалось получить игровой профиль Minecraft.');
    }
    const profile = profileResult.data;
    const uuid = dashedUuid(profile.id);
    if (!uuid || typeof profile.name !== 'string' || !profile.name.trim()) {
      throw providerError('MS_NO_GAME_PROFILE', 'Minecraft Services не вернул корректный игровой профиль.');
    }

    let xuid = String(claims.xid || claims.xuid || decodeJwtPayload(xstsToken).xid || decodeJwtPayload(xstsToken).xuid || '');
    if (!/^\d{1,20}$/.test(xuid)) {
      const xboxProfile = await this.requestJson(
        'https://profile.xboxlive.com/users/me/profile/settings?settings=GameDisplayName',
        {
          accessToken: `XBL3.0 x=${claims.uhs};${xstsToken}`,
          headers: {
            'X-Xbl-Contract-Version': '2',
            Authorization: `XBL3.0 x=${claims.uhs};${xstsToken}`,
          },
          signal,
        },
      );
      xuid = String(xboxProfile.data?.profileUsers?.[0]?.id || '');
    }
    if (!/^\d{1,20}$/.test(xuid)) {
      throw providerError('MS_XBOX_PROFILE', 'Не удалось получить XUID профиля Xbox Live.');
    }

    return {
      uuid,
      username: profile.name.trim(),
      xuid,
      accessToken: minecraftToken,
      licensed: true,
      lastLoginAt: new Date().toISOString(),
    };
  }

  async completeSignIn(application, account, accessToken, { onProgress, signal } = {}) {
    const profile = await this.xboxMinecraftLogin(accessToken, onProgress, { signal });
    const accounts = await application.getTokenCache().getAllAccounts();
    const cachedAccount = accounts.find((item) => item.homeAccountId === account.homeAccountId) || account;
    this.homeAccountId = cachedAccount.homeAccountId;
    this.savedProfile = this.protectedProfile(profile);
    this.launchAccount = { ...profile, provider: 'microsoft', type: 'msa' };
    this.active = this.publicUser(profile);
    this.persistCache(application.getTokenCache().serialize());
    return this.active;
  }

  // Called by the auth bridge when a protocol callback reaches a freshly
  // started launcher that has no in-memory pending promise. The PKCE verifier
  // persisted before opening the browser lets us finish the exchange here.
  async handleColdStartRedirect(rawUrl) {
    if (this.pending || this.authenticating) return false;
    const url = parseAuthUrl(rawUrl);
    if (!url) return false;
    const saved = this.loadPendingAuth();
    if (!saved) return false;
    const params = new URLSearchParams(url.search);
    const returnedState = params.get('state');
    if (!returnedState || returnedState !== saved.state) return false;
    this.clearPendingAuth();
    this.authenticating = true;
    this.operationController = new AbortController();
    const signal = this.operationController.signal;
    try {
      const oauthError = params.get('error');
      if (oauthError) {
        const description = params.get('error_description') || '';
        const cancelled = oauthError === 'access_denied' || /cancel|declin/i.test(description);
        const error = providerError(
          cancelled ? 'MS_AUTH_CANCELLED' : 'MS_OAUTH_ERROR',
          cancelled ? 'Вход Microsoft отменён.' : `Microsoft отклонил авторизацию (${oauthError}).`,
        );
        this.publish(cancelled ? 'cancelled' : 'error', error.message, false);
        this.logger?.warn('microsoft', `Cold-start sign-in failed (${error.code})`);
        return false;
      }
      const code = params.get('code');
      if (!code) {
        this.publish('error', 'Microsoft не вернул код авторизации.', false);
        return false;
      }
      const application = this.getApplication();
      this.publish('microsoft-oauth', 'Microsoft OAuth: завершение входа после возврата в лаунчер…');
      let result;
      try {
        result = await application.acquireTokenByCode({
          code,
          scopes: SCOPES,
          redirectUri: REDIRECT_URI,
          codeVerifier: saved.verifier,
          state: saved.state,
        }, {
          code,
          state: saved.state,
          nonce: saved.nonce,
        });
      } catch {
        this.publish('error', 'Не удалось завершить авторизацию Microsoft. Попробуйте войти снова.', false);
        this.logger?.warn('microsoft', 'Cold-start token exchange failed (MS_OAUTH_ERROR)');
        return false;
      }
      if (!result?.accessToken || !result.account?.homeAccountId) {
        this.publish('error', 'Microsoft не вернул действительный токен доступа.', false);
        return false;
      }
      const user = await this.completeSignIn(application, result.account, result.accessToken, { signal });
      this.publish('success', `Вход выполнен: ${user.username}`, false);
      this.logger?.info('microsoft', `Signed in Minecraft profile "${user.username}" after cold-start callback`);
      return user;
    } catch (error) {
      const known = error instanceof AuthProviderError ? error : providerError('MS_AUTH_ERROR', 'Не удалось выполнить вход Microsoft. Попробуйте снова.');
      this.publish('error', known.message, false);
      this.logger?.warn('microsoft', `Cold-start authentication failed (${known.code})`);
      return false;
    } finally {
      this.authenticating = false;
      this.operationController = null;
    }
  }

  async authenticate({ onProgress } = {}) {
    if (this.authenticating) throw providerError('MS_AUTH_BUSY', 'Авторизация Microsoft уже выполняется.');
    this.authenticating = true;
    this.operationController = new AbortController();
    try {
      const { account, accessToken } = await this.authorizeMicrosoft(onProgress);
      const application = this.getApplication();
      const user = await this.completeSignIn(application, account, accessToken, {
        onProgress,
        signal: this.operationController.signal,
      });
      this.publish('success', `Вход выполнен: ${user.username}`, false);
      this.logger?.info('microsoft', `Signed in Minecraft profile "${user.username}"`);
      return user;
    } catch (error) {
      const known = error instanceof AuthProviderError ? error : providerError('MS_AUTH_ERROR', 'Не удалось выполнить вход Microsoft. Попробуйте снова.');
      if (known.code !== 'MS_AUTH_CANCELLED') {
        this.publish('error', known.message, false);
        this.logger?.warn('microsoft', `Authentication failed (${known.code})`);
      } else {
        this.publish('cancelled', known.message, false);
      }
      throw known;
    } finally {
      this.pendingState = null;
      this.authenticating = false;
      this.operationController = null;
      this.clearPendingAuth();
    }
  }

  async restore({ activate = true } = {}) {
    if (this.active) return this.active;
    try {
      const application = this.getApplication();
      const accounts = await application.getTokenCache().getAllAccounts();
      if (!accounts.length) return null;
      const account = accounts.find((item) => item.homeAccountId === this.homeAccountId) || accounts[0];
      const microsoftToken = await this.getMicrosoftAccessToken(account);
      const profile = await this.xboxMinecraftLogin(microsoftToken);
      this.homeAccountId = account.homeAccountId;
      this.savedProfile = this.protectedProfile(profile);
      this.launchAccount = { ...profile, provider: 'microsoft', type: 'msa' };
      this.active = activate ? this.publicUser(profile, this.savedProfile.createdAt) : null;
      this.persistCache(application.getTokenCache().serialize());
      this.publish('success', `Сессия восстановлена: ${profile.username}`, false);
      this.logger?.info('microsoft', `Restored Microsoft session for "${profile.username}"`);
      return this.active;
    } catch (error) {
      const code = error instanceof AuthProviderError ? error.code : 'MS_RESTORE';
      this.active = null;
      this.launchAccount = null;
      this.publish('reauth', 'Требуется повторный вход Microsoft.', false);
      this.logger?.warn('microsoft', `Session restore requires sign-in (${code})`);
      return null;
    }
  }

  async getLaunchAccount() {
    if (!this.active || !this.launchAccount) {
      const restored = await this.restore();
      if (!restored) throw providerError('MS_AUTH_REQUIRED', 'Сессия Microsoft недоступна. Войдите в аккаунт снова.');
    }
    const application = this.getApplication();
    const accounts = await application.getTokenCache().getAllAccounts();
    const account = accounts.find((item) => item.homeAccountId === this.homeAccountId);
    if (!account) throw providerError('MS_AUTH_REQUIRED', 'Сессия Microsoft не найдена. Войдите снова.');
    const microsoftToken = await this.getMicrosoftAccessToken(account);
    const profile = await this.xboxMinecraftLogin(microsoftToken);
    this.launchAccount = { ...profile, provider: 'microsoft', type: 'msa' };
    this.active = this.publicUser(profile, this.active.createdAt);
    this.savedProfile = this.protectedProfile(profile);
    this.persistCache(application.getTokenCache().serialize());
    return { ...this.active, accessToken: profile.accessToken, xuid: profile.xuid };
  }

  async logout() {
    if (this.application && this.homeAccountId) {
      try {
        const accounts = await this.application.getTokenCache().getAllAccounts();
        const account = accounts.find((item) => item.homeAccountId === this.homeAccountId);
        if (account) await this.application.getTokenCache().removeAccount(account);
      } catch {
        this.logger?.warn('microsoft', 'Could not remove Microsoft account from the MSAL cache.');
      }
    }
    this.active = null;
    this.launchAccount = null;
    this.homeAccountId = null;
    this.savedProfile = null;
    try { fs.rmSync(this.sessionFile(), { force: true }); } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    this.publish('idle', '', false);
    return { ok: true };
  }

  async register() {
    throw providerError('NOT_SUPPORTED', 'Microsoft-аккаунты не регистрируются в VibeLauncher; используйте вход Microsoft.');
  }
}

module.exports = {
  MicrosoftAuthProvider,
  CLIENT_ID,
  REDIRECT_URI,
  AUTH_PROTOCOL,
  SCOPES,
  dashedUuid,
};

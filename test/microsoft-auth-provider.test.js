'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { PublicClientApplication } = require('@azure/msal-node');
const {
  MicrosoftAuthProvider,
  CLIENT_ID,
  REDIRECT_URI,
  SCOPES,
} = require('../src/main/auth/MicrosoftAuthProvider');

const profile = {
  id: '0123456789abcdef0123456789abcdef',
  name: 'MinecraftTester',
};
const account = { homeAccountId: 'home-account-id', username: 'test@example.com' };

function response(data, status = 200) {
  return { ok: status >= 200 && status < 300, status, async text() { return JSON.stringify(data); } };
}

function createProvider({ mutateResponse, cancelInBrowser = false, sessionDir, protocolReady } = {}) {
  const dir = sessionDir || fs.mkdtempSync(path.join(os.tmpdir(), 'vibe-microsoft-'));
  let provider;
  const calls = [];
  const http = {
    async fetch(url, options) {
      calls.push({ url, options });
      let result;
      if (url.endsWith('/user/authenticate')) {
        result = response({ Token: 'xbox-token', DisplayClaims: { xui: [{ uhs: 'user-hash' }] } });
      } else if (url.endsWith('/xsts/authorize')) {
        result = response({ Token: 'xsts-token', DisplayClaims: { xui: [{ uhs: 'xsts-user-hash', xid: '2533274790000000' }] } });
      } else if (url.endsWith('/login_with_xbox')) {
        result = response({ access_token: 'minecraft-access-token', expires_in: 86400 });
      } else if (url.endsWith('/entitlements/mcstore')) {
        result = response({ items: [{ name: 'game_minecraft' }] });
      } else if (url.endsWith('/minecraft/profile')) {
        result = response(profile);
      } else {
        throw new Error(`Unexpected URL: ${url}`);
      }
      return mutateResponse ? mutateResponse(url, result) : result;
    },
  };
  let cachePlugin;
  let cached = '{"initial":true}';
  const cache = {
    async getAllAccounts() {
      await cachePlugin?.beforeCacheAccess({ tokenCache: this });
      return [account];
    },
    async removeAccount() {},
    serialize() { return cached; },
    async deserialize(value) { cached = value; },
  };
  const msalFactory = (config) => {
    cachePlugin = config.cache.cachePlugin;
    assert.equal(config.auth.clientId, CLIENT_ID);
    assert.equal(config.auth.authority, 'https://login.microsoftonline.com/consumers');
    return {
      getAuthCodeUrl: async (request) => {
        assert.deepEqual(request.scopes, SCOPES);
        assert.equal(request.redirectUri, REDIRECT_URI);
        assert.equal(request.codeChallengeMethod, 'S256');
        return `https://login.microsoftonline.com/authorize?state=${encodeURIComponent(request.state)}`;
      },
      async acquireTokenByCode(request, callback) {
        assert.ok(request.codeVerifier);
        assert.equal(callback.code, 'oauth-code');
        assert.ok(callback.state);
        assert.ok(callback.nonce);
        await cachePlugin.beforeCacheAccess({ tokenCache: cache });
        cached = '{"cached":true}';
        await cachePlugin.afterCacheAccess({ cacheHasChanged: true, tokenCache: cache });
        return { accessToken: 'microsoft-access-token', account };
      },
      async acquireTokenSilent() {
        return { accessToken: 'refreshed-microsoft-access-token', account };
      },
      getTokenCache: () => cache,
    };
  };
  const safeStorage = {
    isEncryptionAvailable: () => true,
    encryptString: (value) => Buffer.from(Buffer.from(value, 'utf8').toString('base64'), 'utf8'),
    decryptString: (value) => Buffer.from(Buffer.from(value).toString('utf8'), 'base64').toString('utf8'),
  };
  provider = new MicrosoftAuthProvider({
    paths: { microsoftSessionFile: () => path.join(dir, 'microsoft-session.json') },
    http,
    logger: null,
    safeStorage,
    shell: {
      async openExternal(url) {
        if (cancelInBrowser) {
          provider.cancel();
          return;
        }
        const state = new URL(url).searchParams.get('state');
        provider.handleRedirectUrl(`${REDIRECT_URI}?code=oauth-code&state=${state}`);
      },
    },
    msalFactory,
    ...(protocolReady ? { protocolReady } : {}),
  });
  return { provider, calls, dir, safeStorage };
}

test('installed MSAL creates the expected public-client authorization request', async () => {
  const application = new PublicClientApplication({
    auth: {
      clientId: CLIENT_ID,
      authority: 'https://login.microsoftonline.com/consumers',
    },
  });
  const authUrl = await application.getAuthCodeUrl({
    scopes: SCOPES,
    redirectUri: REDIRECT_URI,
    state: 'test-state',
    nonce: 'test-nonce',
    codeChallenge: 'test-challenge',
    codeChallengeMethod: 'S256',
    prompt: 'select_account',
  });
  const url = new URL(authUrl);
  assert.equal(url.hostname, 'login.microsoftonline.com');
  assert.ok(url.pathname.endsWith('/consumers/oauth2/v2.0/authorize'));
  assert.equal(url.searchParams.get('redirect_uri'), REDIRECT_URI);
  assert.ok(url.searchParams.get('scope').includes('XboxLive.signin'));
  assert.ok(url.searchParams.get('scope').includes('offline_access'));
});

test('Microsoft sign-in validates Xbox, entitlements and Minecraft profile without exposing tokens', async () => {
  const f = createProvider();
  try {
    const progress = [];
    const user = await f.provider.authenticate({ onProgress: (item) => progress.push(item) });
    assert.equal(user.provider, 'microsoft');
    assert.equal(user.username, profile.name);
    assert.equal(user.uuid, '01234567-89ab-cdef-0123-456789abcdef');
    assert.equal(user.xuid, '2533274790000000');
    assert.equal(user.licensed, true);
    assert.equal(user.accessToken, undefined);
    assert.equal(f.provider.launchAccount.accessToken, 'minecraft-access-token');
    assert.deepEqual(f.calls.map((call) => new URL(call.url).pathname), [
      '/user/authenticate',
      '/xsts/authorize',
      '/authentication/login_with_xbox',
      '/entitlements/mcstore',
      '/minecraft/profile',
    ]);
    const xboxRequest = JSON.parse(f.calls[0].options.body);
    assert.deepEqual(xboxRequest.Properties, {
      AuthMethod: 'RPS',
      SiteName: 'user.auth.xboxlive.com',
      RpsTicket: 'd=microsoft-access-token',
    });
    assert.equal(xboxRequest.RelyingParty, 'http://auth.xboxlive.com');
    assert.equal(xboxRequest.TokenType, 'JWT');
    const xstsRequest = JSON.parse(f.calls[1].options.body);
    assert.deepEqual(xstsRequest.Properties, { SandboxId: 'RETAIL', UserTokens: ['xbox-token'] });
    assert.equal(xstsRequest.RelyingParty, 'rp://api.minecraftservices.com/');
    assert.equal(xstsRequest.TokenType, 'JWT');
    const minecraftRequest = JSON.parse(f.calls[2].options.body);
    assert.equal(minecraftRequest.identityToken, 'XBL3.0 x=xsts-user-hash;xsts-token');
    assert.ok(progress.some((item) => item.stage === 'microsoft-oauth'));
    assert.ok(progress.some((item) => item.stage === 'xbox-live'));
    assert.ok(progress.some((item) => item.stage === 'xsts'));
    assert.ok(progress.some((item) => item.stage === 'minecraft-services'));
    assert.ok(progress.some((item) => item.stage === 'entitlements'));
    assert.ok(progress.some((item) => item.stage === 'minecraft-profile'));
    const stored = fs.readFileSync(path.join(f.dir, 'microsoft-session.json'), 'utf8');
    assert.equal(stored.includes('minecraft-access-token'), false);
    assert.equal(stored.includes('microsoft-access-token'), false);
    const savedSession = JSON.parse(f.safeStorage.decryptString(Buffer.from(stored, 'utf8')));
    assert.equal(savedSession.profile.minecraftAccessToken, 'minecraft-access-token');
    assert.equal(JSON.stringify(f.provider.getPublicState()).includes('accessToken'), false);
  } finally {
    fs.rmSync(f.dir, { recursive: true, force: true });
  }
});

test('Microsoft sign-in rejects accounts without Minecraft entitlements', async () => {
  const f = createProvider({
    mutateResponse(url, result) {
      return url.endsWith('/entitlements/mcstore') ? response({ items: [] }) : result;
    },
  });
  try {
    await assert.rejects(
      () => f.provider.authenticate(),
      (error) => error.code === 'MS_NO_LICENSE',
    );
    assert.equal(f.provider.getActiveUser(), null);
    assert.equal(f.provider.launchAccount, null);
  } finally {
    fs.rmSync(f.dir, { recursive: true, force: true });
  }
});

test('Microsoft sign-in does not treat unrelated Minecraft products as Java entitlement', async () => {
  const f = createProvider({
    mutateResponse(url, result) {
      return url.endsWith('/entitlements/mcstore')
        ? response({ items: [{ name: 'minecraft_dungeons' }, { id: 'game_minecraft' }] })
        : result;
    },
  });
  try {
    await assert.rejects(
      () => f.provider.authenticate(),
      (error) => error.code === 'MS_NO_LICENSE',
    );
    assert.equal(f.provider.getActiveUser(), null);
  } finally {
    fs.rmSync(f.dir, { recursive: true, force: true });
  }
});

test('Minecraft Services authorization failure includes safe HTTP diagnostics only', async () => {
  const f = createProvider({
    mutateResponse(url, result) {
      return url.endsWith('/login_with_xbox')
        ? response({
          error: 'InvalidUserToken',
        errorMessage: 'Invalid credentials. XBL3.0 x=user-hash;xsts-token microsoft-access-token xbox-token',
          developerMessage: 'minecraft-access-token',
        }, 401)
        : result;
    },
  });
  try {
    await assert.rejects(
      () => f.provider.authenticate(),
      (error) => {
        assert.equal(error.code, 'MS_MINECRAFT_AUTH');
        assert.match(error.message, /HTTP 401; код сервера: InvalidUserToken/);
        assert.match(error.message, /Invalid credentials/);
        assert.match(error.message, /\[скрыто\]/);
        assert.match(error.message, /повторите вход/);
        assert.equal(error.message.includes('xsts-token'), false);
        assert.equal(error.message.includes('xbox-token'), false);
        assert.equal(error.message.includes('minecraft-access-token'), false);
        assert.equal(error.message.includes('microsoft-access-token'), false);
        assert.deepEqual(error.diagnostic, {
          stage: 'minecraft-services',
          httpStatus: 401,
          errorCode: 'InvalidUserToken',
          errorMessage: 'Invalid credentials. XBL3.0 [скрыто] [скрыто] [скрыто]',
        });
        return true;
      },
    );
    assert.equal(f.provider.getActiveUser(), null);
  } finally {
    fs.rmSync(f.dir, { recursive: true, force: true });
  }
});

test('Minecraft Services authorization diagnostics do not expose unknown response fields', async () => {
  const f = createProvider({
    mutateResponse(url, result) {
      return url.endsWith('/login_with_xbox')
        ? response({
          error: 'account@example.invalid',
          errorMessage: 'do not show this response body',
        }, 403)
        : result;
    },
  });
  try {
    await assert.rejects(
      () => f.provider.authenticate(),
      (error) => {
        assert.equal(error.code, 'MS_MINECRAFT_AUTH');
        assert.match(error.message, /HTTP 403/);
        assert.equal(error.message.includes('account@example.invalid'), false);
        assert.match(error.message, /сообщение сервера/);
        assert.match(error.message, /do not show this response body/);
        return true;
      },
    );
  } finally {
    fs.rmSync(f.dir, { recursive: true, force: true });
  }
});

test('Minecraft Services keeps HTTP status when an error body is missing or not JSON', async () => {
  const f = createProvider({
    mutateResponse(url, result) {
      return url.endsWith('/login_with_xbox')
        ? { ok: false, status: 403, async text() { return 'upstream error'; } }
        : result;
    },
  });
  try {
    await assert.rejects(
      () => f.provider.authenticate(),
      (error) => {
        assert.equal(error.code, 'MS_MINECRAFT_AUTH');
        assert.match(error.message, /HTTP 403/);
        assert.match(error.message, /без безопасного текстового сообщения в JSON/);
        assert.deepEqual(error.diagnostic, {
          stage: 'minecraft-services',
          httpStatus: 403,
          errorCode: null,
          errorMessage: null,
        });
        assert.equal(error.message.includes('upstream error'), false);
        return true;
      },
    );
  } finally {
    fs.rmSync(f.dir, { recursive: true, force: true });
  }
});

for (const scenario of [
  {
    name: 'Xbox profile absence',
    url: '/user/authenticate',
    result: response({ XErr: 2148916233 }, 401),
    expectedCode: 'MS_NO_XBOX_PROFILE',
  },
  {
    name: 'XSTS rejection',
    url: '/xsts/authorize',
    result: response({ XErr: 2148916235 }, 401),
    expectedCode: 'MS_XSTS',
  },
  {
    name: 'missing Minecraft profile',
    url: '/minecraft/profile',
    result: response({ error: 'NOT_FOUND' }, 404),
    expectedCode: 'MS_NO_GAME_PROFILE',
  },
  {
    name: 'expired Minecraft token',
    url: '/entitlements/mcstore',
    result: response({ error: 'UNAUTHORIZED' }, 401),
    expectedCode: 'MS_TOKEN_EXPIRED',
  },
]) {
  test(`Microsoft sign-in reports ${scenario.name} separately`, async () => {
    const f = createProvider({
      mutateResponse(url, result) {
        return url.endsWith(scenario.url) ? scenario.result : result;
      },
    });
    try {
      await assert.rejects(
        () => f.provider.authenticate(),
        (error) => error.code === scenario.expectedCode,
      );
      assert.equal(f.provider.getActiveUser(), null);
      assert.equal(f.provider.launchAccount, null);
    } finally {
      fs.rmSync(f.dir, { recursive: true, force: true });
    }
  });
}

for (const scenario of [
  {
    name: 'empty Xbox token',
    url: '/user/authenticate',
    result: response({ Token: '', DisplayClaims: { xui: [{ uhs: 'user-hash' }] } }),
    expectedCode: 'MS_XBOX_AUTH',
  },
  {
    name: 'empty XSTS token',
    url: '/xsts/authorize',
    result: response({ Token: '', DisplayClaims: { xui: [{ uhs: 'user-hash' }] } }),
    expectedCode: 'MS_XSTS',
  },
  {
    name: 'empty Minecraft token',
    url: '/login_with_xbox',
    result: response({ access_token: '' }),
    expectedCode: 'MS_MINECRAFT_AUTH',
  },
]) {
  test(`Microsoft sign-in rejects ${scenario.name}`, async () => {
    const f = createProvider({
      mutateResponse(url, result) {
        return url.endsWith(scenario.url) ? scenario.result : result;
      },
    });
    try {
      await assert.rejects(
        () => f.provider.authenticate(),
        (error) => error.code === scenario.expectedCode,
      );
      assert.equal(f.provider.getActiveUser(), null);
      assert.equal(f.provider.launchAccount, null);
    } finally {
      fs.rmSync(f.dir, { recursive: true, force: true });
    }
  });
}

test('Minecraft API requests use bearer tokens and time out while reading the response body', async () => {
  let capturedOptions;
  const provider = new MicrosoftAuthProvider({
    http: {
      async fetch(_url, options) {
        capturedOptions = options;
        return {
          ok: true,
          status: 200,
          text: () => new Promise((_resolve, reject) => {
            options.signal.addEventListener('abort', () => reject(options.signal.reason), { once: true });
          }),
        };
      },
    },
  });

  await assert.rejects(
    () => provider.requestJson('https://api.minecraftservices.com/test', {
      accessToken: 'sample-token',
      timeoutMs: 10,
    }),
    (error) => error.code === 'MS_NETWORK_TIMEOUT',
  );
  assert.equal(capturedOptions.headers.Authorization, 'Bearer sample-token');
});

test('Microsoft OAuth cancellation is reported without creating an account', async () => {
  const f = createProvider({ cancelInBrowser: true });
  try {
    await assert.rejects(
      () => f.provider.authenticate(),
      (error) => error.code === 'MS_AUTH_CANCELLED',
    );
    assert.equal(f.provider.getActiveUser(), null);
  } finally {
    fs.rmSync(f.dir, { recursive: true, force: true });
  }
});

test('skin upload keeps the Microsoft access token in the main process', async () => {
  const logs = [];
  let request;
  const provider = new MicrosoftAuthProvider({
    http: {
      async fetch(url, options) {
        request = { url, options };
        return { ok: true, status: 204 };
      },
    },
    logger: { info: (...args) => logs.push(args) },
  });
  provider.active = { provider: 'microsoft', username: 'MinecraftTester' };
  provider.getLaunchAccount = async () => ({ accessToken: 'secret-minecraft-token' });
  assert.deepEqual(await provider.applySkin(Buffer.from('png-bytes'), 'slim'), { applied: true });
  assert.equal(request.url, 'https://api.minecraftservices.com/minecraft/profile/skins');
  assert.equal(request.options.method, 'POST');
  assert.match(request.options.headers.Authorization, /^Bearer /);
  assert.equal(request.options.body.get('variant'), 'slim');
  assert.equal(request.options.body.get('file').name, 'skin.png');
  assert.equal(JSON.stringify(logs).includes('secret-minecraft-token'), false);
});

test('skin upload reports HTTP failures without response bodies or credentials', async () => {
  const provider = new MicrosoftAuthProvider({
    http: { async fetch() { return { ok: false, status: 403, async text() { return 'secret-minecraft-token'; } }; } },
    logger: null,
  });
  provider.active = { provider: 'microsoft', username: 'MinecraftTester' };
  provider.getLaunchAccount = async () => ({ accessToken: 'secret-minecraft-token' });
  await assert.rejects(
    () => provider.applySkin(Buffer.from('png-bytes'), 'classic'),
    (error) => error.code === 'MS_SKIN_UPLOAD'
      && error.message.includes('HTTP 403')
      && !error.message.includes('secret-minecraft-token'),
  );
});

test('Microsoft redirect callback accepts URL variants and pasted browser links', async () => {
  const f = createProvider();
  try {
    const { provider } = f;
    provider.pendingState = 'state-variant';
    const pending = provider.waitForCallback();
    const upper = REDIRECT_URI.replace('msal', 'MSAL').replace('://auth', '://AUTH/');
    assert.equal(provider.handleRedirectUrl(`"${upper}?code=variant-code&state=state-variant"`), true);
    assert.deepEqual(await pending, { code: 'variant-code', state: 'state-variant' });

    await assert.rejects(
      async () => provider.submitRedirectUrl(`${REDIRECT_URI}?code=late&state=x`),
      (error) => error.code === 'MS_AUTH_NOT_PENDING',
    );

    provider.pendingState = 'state-manual';
    const manualPending = provider.waitForCallback();
    await assert.rejects(
      async () => provider.submitRedirectUrl('https://example.com/?code=nope'),
      (error) => error.code === 'MS_OAUTH_LINK',
    );
    await assert.rejects(
      async () => provider.submitRedirectUrl('   '),
      (error) => error.code === 'MS_OAUTH_LINK',
    );
    assert.deepEqual(
      provider.submitRedirectUrl(`  ${REDIRECT_URI}?code=manual-code&state=state-manual  `),
      { accepted: true },
    );
    assert.deepEqual(await manualPending, { code: 'manual-code', state: 'state-manual' });

    provider.pendingState = 'state-bad';
    const badPending = provider.waitForCallback();
    assert.equal(provider.handleRedirectUrl(`${REDIRECT_URI}?code=evil&state=wrong-state`), true);
    await assert.rejects(() => badPending, (error) => error.code === 'MS_INVALID_STATE');

    provider.pendingState = 'state-denied';
    const deniedPending = provider.waitForCallback();
    assert.equal(provider.handleRedirectUrl(`${REDIRECT_URI}?error=access_denied&state=state-denied`), true);
    await assert.rejects(() => deniedPending, (error) => error.code === 'MS_AUTH_CANCELLED');
  } finally {
    fs.rmSync(f.dir, { recursive: true, force: true });
  }
});

test('Microsoft sign-in continues with the manual callback fallback when the URI handler is unavailable', async () => {
  const f = createProvider();
  try {
    f.provider.protocolReady = () => false;
    let statusDuringBrowser = '';
    const openExternal = f.provider.shell.openExternal;
    f.provider.shell.openExternal = async (url) => {
      statusDuringBrowser = f.provider.status.message;
      return openExternal(url);
    };
    const user = await f.provider.authenticate();
    assert.equal(user.username, profile.name);
    assert.match(statusDuringBrowser, /адресной строки|ссылку/i);
  } finally {
    fs.rmSync(f.dir, { recursive: true, force: true });
  }
});

test('Microsoft cold-start callback completes sign-in from the persisted PKCE state', async () => {
  const first = createProvider();
  try {
    first.provider.shell.openExternal = async () => {};
    const originalLog = first.provider.logger;
    first.provider.logger = null;
    const authorization = first.provider.authorizeMicrosoft().catch(() => {});
    const pendingFile = first.provider.pendingAuthFile();
    for (let i = 0; i < 100 && (!fs.existsSync(pendingFile) || !first.provider.pending); i++) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    assert.equal(fs.existsSync(pendingFile), true);
    assert.ok(first.provider.pending, 'authorizeMicrosoft must be waiting for the callback');
    const saved = JSON.parse(fs.readFileSync(pendingFile, 'utf8'));
    first.provider.cancel();
    await authorization;
    first.provider.logger = originalLog;

    const restarted = createProvider({ sessionDir: first.dir });
    try {
      const user = await restarted.provider.handleColdStartRedirect(
        `${REDIRECT_URI}?code=oauth-code&state=${encodeURIComponent(saved.state)}`,
      );
      assert.equal(user.username, profile.name);
      assert.equal(user.provider, 'microsoft');
      assert.equal(fs.existsSync(restarted.provider.pendingAuthFile()), false);
    } finally {
      fs.rmSync(restarted.dir, { recursive: true, force: true });
    }
  } finally {
    fs.rmSync(first.dir, { recursive: true, force: true });
  }
});

test('Microsoft session restore refreshes MSAL access and revalidates Minecraft', async () => {
  const first = createProvider();
  try {
    await first.provider.authenticate();
    const restored = createProvider({ sessionDir: first.dir });
    const user = await restored.provider.restore();
    assert.equal(user.username, profile.name);
    assert.equal(user.provider, 'microsoft');
    assert.equal(restored.provider.launchAccount.accessToken, 'minecraft-access-token');
    assert.equal(restored.calls.length, 5);
  } finally {
    fs.rmSync(first.dir, { recursive: true, force: true });
  }
});

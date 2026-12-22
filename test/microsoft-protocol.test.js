'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  AUTH_PROTOCOL,
  normalizeAuthUrl,
  extractAuthUrl,
  parseAuthUrl,
  buildProtocolCommand,
  registerWindowsProtocol,
  createAuthBridge,
} = require('../src/main/auth/AuthProtocol');
const { REDIRECT_URI } = require('../src/main/auth/MicrosoftAuthProvider');
const { registerIpc } = require('../src/main/Ipc');

const root = path.join(__dirname, '..');

test('auth protocol helpers normalize quoted, upper-case and trailing-slash callback URLs', () => {
  assert.equal(AUTH_PROTOCOL, 'msal1169d87d-0ba9-4adb-bedc-38bc35d394ce');
  assert.equal(REDIRECT_URI, `${AUTH_PROTOCOL}://auth`);
  const upper = 'MSAL1169D87D-0BA9-4ADB-BEDC-38BC35D394CE://AUTH/?code=abc&state=xyz';
  assert.equal(normalizeAuthUrl(`"${upper}"`), upper);
  assert.equal(normalizeAuthUrl(`  '${REDIRECT_URI}?code=1&state=2'  `), `${REDIRECT_URI}?code=1&state=2`);
  assert.equal(normalizeAuthUrl('--callback=MSAL1169D87D-0BA9-4ADB-BEDC-38BC35D394CE://auth?code=3'), upper.replace('AUTH/?code=abc&state=xyz', 'auth?code=3'));
  assert.equal(normalizeAuthUrl('https://example.com/'), '');

  assert.ok(parseAuthUrl(`${REDIRECT_URI}?code=abc&state=xyz`));
  assert.ok(parseAuthUrl(`${upper}&extra=1`));
  assert.ok(parseAuthUrl(`${AUTH_PROTOCOL}:///auth?code=abc`));
  assert.equal(parseAuthUrl('msal1169d87d-0ba9-4adb-bedc-38bc35d394ce://evil?code=abc'), null);
  assert.equal(parseAuthUrl('https://login.microsoftonline.com/'), null);
  assert.equal(extractAuthUrl(['VibeLauncher.exe', '--flag', `"${REDIRECT_URI}?code=7&state=8"`]), `${REDIRECT_URI}?code=7&state=8`);
});

test('auth bridge queues cold-start callbacks, handles late ones and reports dropped callbacks', async () => {
  const logs = [];
  const unhandled = [];
  let microsoft = null;
  const bridge = createAuthBridge({
    getMicrosoft: () => microsoft,
    logger: { info: (message) => logs.push(['info', message]), warn: (message) => logs.push(['warn', message]) },
    onUnhandled: (item) => unhandled.push(item),
  });

  // Cold start: URL passed on the command line before services exist.
  const cold = `${REDIRECT_URI}?code=cold&state=state-cold`;
  assert.equal(bridge.handleArgs(['VibeLauncher.exe', cold], 'argv'), true);
  assert.equal(bridge.size(), 1);
  assert.equal(bridge.enqueue(cold, 'duplicate'), false);
  assert.equal(bridge.size(), 1, 'duplicate queued URLs must not pile up');

  const handled = [];
  microsoft = { handleRedirectUrl: (url) => { handled.push(url); return url === cold; } };
  assert.equal(await bridge.flush('startup-ready'), 1);
  assert.equal(bridge.size(), 0);
  assert.deepEqual(handled, [cold]);
  assert.ok(logs.some(([level, message]) => level === 'info' && /handled \(startup-ready:argv\)/.test(message)));

  // Warm callback from second-instance is delivered immediately.
  microsoft = { handleRedirectUrl: (url) => { handled.push(url); return true; } };
  const warm = `${REDIRECT_URI}?code=warm&state=state-warm`;
  assert.equal(bridge.enqueue(`"${warm.replace('msal', 'MSAL')}"`, 'second-instance'), true);
  assert.equal(bridge.size(), 0);
  assert.equal(handled.at(-1), warm.replace('msal', 'MSAL'));

  // Callback without a pending sign-in in this process is dropped with a log.
  let pending = false;
  microsoft = { handleRedirectUrl: () => pending };
  const stale = `${REDIRECT_URI}?code=stale&state=state-stale`;
  assert.equal(bridge.enqueue(stale, 'open-url'), false);
  pending = true;
  assert.equal(await bridge.flush('retry'), 1);
  microsoft = { handleRedirectUrl: () => false };
  assert.equal(bridge.enqueue(stale, 'open-url'), false);
  assert.equal(await bridge.flush('startup-ready'), 0);
  assert.deepEqual(unhandled.map((item) => item.url), [stale]);
  assert.ok(logs.some(([level, message]) => level === 'warn' && /dropped/.test(message)));
});

test('auth bridge completes cold-start callbacks from persisted PKCE state', async () => {
  const logs = [];
  const unhandled = [];
  const cold = `${REDIRECT_URI}?code=restart-code&state=state-restart`;
  const coldStartCalls = [];
  const bridge = createAuthBridge({
    getMicrosoft: () => ({
      handleRedirectUrl: () => false,
      handleColdStartRedirect: async (url) => {
        coldStartCalls.push(url);
        return { username: 'RestartedUser' };
      },
    }),
    logger: { info: (message) => logs.push(['info', message]), warn: (message) => logs.push(['warn', message]) },
    onUnhandled: (item) => unhandled.push(item),
  });
  assert.equal(bridge.handleArgs(['VibeLauncher.exe', cold], 'argv'), true);
  assert.equal(await bridge.flush('startup-ready'), 1);
  assert.deepEqual(coldStartCalls, [cold]);
  assert.equal(unhandled.length, 0);
  assert.ok(logs.some(([level, message]) => level === 'info' && /cold-start/.test(message)));
});

test('Windows protocol registration writes the current executable and fallback args', () => {
  const calls = [];
  const spawn = (file, args) => {
    calls.push([file, ...args]);
    return { status: 0 };
  };
  assert.equal(
    registerWindowsProtocol(AUTH_PROTOCOL, 'C:\\Apps\\Vibe Launcher\\VibeLauncher.exe', [], { spawn }),
    true,
  );
  assert.equal(calls.length, 4);
  const commandCall = calls[3];
  assert.equal(commandCall[0], 'reg.exe');
  assert.ok(commandCall.includes(`HKCU\\Software\\Classes\\${AUTH_PROTOCOL}\\shell\\open\\command`));
  const command = commandCall[commandCall.length - 2];
  assert.equal(command, '"C:\\Apps\\Vibe Launcher\\VibeLauncher.exe" "%1"');
  assert.equal(buildProtocolCommand('C:\\electron.exe', ['C:\\app\\main.js']), '"C:\\electron.exe" "C:\\app\\main.js" "%1"');

  const failing = () => ({ status: 1 });
  assert.equal(registerWindowsProtocol(AUTH_PROTOCOL, 'C:\\VibeLauncher.exe', [], { spawn: failing }), false);
});

test('Microsoft auth callback IPC accepts pasted links and exposes structured errors', async () => {
  const handlers = new Map();
  const mainFrame = {};
  const webContents = { mainFrame, isDestroyed: () => false, send() {} };
  const window = { webContents };
  const calls = [];
  const microsoft = {
    getActiveUser: () => null,
    getPublicState: () => ({ user: null, status: { stage: 'idle', busy: false } }),
    async authenticate() { return null; },
    submitRedirectUrl: (url) => {
      calls.push(url);
      if (url === 'bad') {
        const error = new Error('Это не ссылка возврата Microsoft.');
        error.code = 'MS_OAUTH_LINK';
        throw error;
      }
      return { accepted: true };
    },
    cancel: () => ({ cancelled: true }),
    async restore() { return null; },
    async logout() { return { ok: true }; },
  };
  const services = {
    paths: {},
    logger: { info() {}, warn() {}, error() {} },
    accounts: { getActiveUser: () => null, logout: async () => ({ ok: true }), listUsers: () => [] },
    elyby: { getActiveUser: () => null, logout: async () => ({ ok: true }) },
    microsoft,
    authProviders: { list: () => [] },
  };
  const ipcMain = {
    handle: (channel, fn) => handlers.set(channel, fn),
    removeHandler: (channel) => handlers.delete(channel),
    on() {},
    removeListener() {},
  };
  const cleanup = registerIpc({ getWindow: () => window, services, ipcMain });
  const event = { sender: webContents, senderFrame: mainFrame };
  try {
    const ok = await handlers.get('auth:microsoft-callback')(event, { url: `${REDIRECT_URI}?code=1&state=2` });
    assert.equal(ok.ok, true);
    assert.deepEqual(ok.data, { accepted: true });
    const failed = await handlers.get('auth:microsoft-callback')(event, { url: 'bad' });
    assert.equal(failed.ok, false);
    assert.equal(failed.error.code, 'MS_OAUTH_LINK');
    assert.match(failed.error.message, /не ссылка возврата/);
    assert.deepEqual(calls[0], `${REDIRECT_URI}?code=1&state=2`);
    cleanup();
    assert.equal(handlers.has('auth:microsoft-callback'), false);
  } finally {
    cleanup();
  }
});

test('Microsoft auth callback IPC falls back to cold-start PKCE exchange when no sign-in is pending', async () => {
  const handlers = new Map();
  const mainFrame = {};
  const webContents = { mainFrame, isDestroyed: () => false, send() {} };
  const window = { webContents };
  const coldUrl = `${REDIRECT_URI}?code=cold-paste&state=state-cold`;
  const calls = [];
  const recorded = [];
  const loggedOut = [];
  const microsoft = {
    getActiveUser: () => null,
    getPublicState: () => ({ user: null, status: { stage: 'idle', busy: false } }),
    async authenticate() { return null; },
    submitRedirectUrl: (url) => {
      calls.push(url);
      const error = new Error('Вход Microsoft сейчас не ожидает подтверждения.');
      error.code = 'MS_AUTH_NOT_PENDING';
      throw error;
    },
    handleColdStartRedirect: async (url) => {
      calls.push(`cold:${url}`);
      return url === coldUrl ? { username: 'ColdUser', provider: 'microsoft' } : false;
    },
    cancel() { return {}; },
    async logout() { return {}; },
  };
  const services = {
    paths: {},
    logger: { info() {}, warn() {}, error() {} },
    accounts: { getActiveUser: () => ({ username: 'local' }), logout: async () => { loggedOut.push('local'); }, listUsers: () => [] },
    elyby: { getActiveUser: () => null, logout: async () => ({ ok: true }) },
    recentSessions: { record: (user) => recorded.push(user) },
    microsoft,
    authProviders: { list: () => [] },
  };
  const ipcMain = {
    handle: (channel, fn) => handlers.set(channel, fn),
    removeHandler: (channel) => handlers.delete(channel),
    on() {},
    removeListener() {},
  };
  const cleanup = registerIpc({ getWindow: () => window, services, ipcMain });
  const event = { sender: webContents, senderFrame: mainFrame };
  try {
    const ok = await handlers.get('auth:microsoft-callback')(event, { url: coldUrl });
    assert.equal(ok.ok, true);
    assert.deepEqual(ok.data, { accepted: true, user: { username: 'ColdUser', provider: 'microsoft' } });
    assert.deepEqual(calls, [coldUrl, `cold:${coldUrl}`]);
    assert.deepEqual(loggedOut, ['local']);
    assert.equal(recorded.length, 1);
    assert.equal(recorded[0].username, 'ColdUser');
  } finally {
    cleanup();
  }
});

test('renderer exposes the manual Microsoft callback fallback and main uses the auth bridge', () => {
  const html = fs.readFileSync(path.join(root, 'ui', 'index.html'), 'utf8');
  for (const id of ['authMsHelp', 'authMsCallbackUrl', 'authMsCallbackSubmit']) {
    assert.equal(html.split(`id="${id}"`).length - 1, 1, `expected exactly one #${id}`);
  }
  assert.ok(html.indexOf('id="authMsHelp"') > html.indexOf('id="authForm"'));
  const auth = fs.readFileSync(path.join(root, 'ui', 'js', 'auth.js'), 'utf8');
  assert.match(auth, /vibe\.auth\.microsoftCallback\(/);
  assert.match(auth, /submitManualCallback\(/);
  assert.match(auth, /updateMsHelp\(/);
  const preload = fs.readFileSync(path.join(root, 'preload.js'), 'utf8');
  assert.match(preload, /microsoftCallback: \(data\) => invoke\('auth:microsoft-callback', data\)/);
  assert.match(preload, /'auth:session-updated'/);
  const app = fs.readFileSync(path.join(root, 'ui', 'js', 'app.js'), 'utf8');
  assert.match(app, /vibe\.on\('auth:session-updated'/);
  const main = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
  assert.equal(main.includes('pendingAuthUrls'), false);
  assert.match(main, /authBridge\.handleArgs\(commandLine, 'second-instance'\)/);
  assert.match(main, /await authBridge\.flush\('startup-ready'\)/);
  assert.match(main, /mainWindow\.webContents\.send\('auth:session-updated'/);
  assert.match(main, /handleColdStartRedirect|authBridge\.flush\('second-instance'\)/);
  assert.match(main, /authBridge\.handleArgs\(process\.argv, 'argv'\)/);
  assert.match(main, /registerWindowsProtocol\(AUTH_PROTOCOL/);
  const startup = main.slice(main.indexOf('async function startup()'));
  assert.match(startup.slice(0, 400), /authProtocolRegistered = registerAuthProtocol\(\)/);
});

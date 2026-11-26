'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { registerIpc } = require('../src/main/Ipc');
const { AuthProviderError } = require('../src/main/auth/AuthProvider');

test('Microsoft authentication is exposed only through validated IPC and returns public account data', async () => {
  const handlers = new Map();
  const listeners = new Map();
  const messages = [];
  const mainFrame = {};
  const webContents = {
    mainFrame,
    isDestroyed: () => false,
    send: (channel, payload) => messages.push({ channel, payload }),
  };
  const window = { webContents };
  let currentWindow = window;
  let activeMicrosoft = null;
  const user = {
    username: 'MinecraftTester',
    uuid: '01234567-89ab-cdef-0123-456789abcdef',
    provider: 'microsoft',
    xuid: '2533274790000000',
    licensed: true,
  };
  const microsoft = {
    getActiveUser: () => activeMicrosoft,
    getPublicState: () => ({ user: activeMicrosoft, status: { stage: 'idle', busy: false } }),
    async authenticate({ onProgress }) {
      onProgress({ stage: 'xbox', message: 'Проверка Xbox Live…' });
      activeMicrosoft = user;
      return user;
    },
    cancel: () => ({ cancelled: true }),
    async restore() { activeMicrosoft = user; return user; },
    async logout() { activeMicrosoft = null; return { ok: true }; },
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
    on: (channel, fn) => listeners.set(channel, fn),
    removeListener: (channel) => listeners.delete(channel),
  };
  const cleanup = registerIpc({ getWindow: () => currentWindow, services, ipcMain });
  const event = { sender: webContents, senderFrame: mainFrame };
  try {
    const state = await handlers.get('auth:microsoft-state')(event);
    assert.equal(state.ok, true);
    assert.equal(state.data.user, null);

    const result = await handlers.get('auth:microsoft-login')(event);
    assert.equal(result.ok, true);
    assert.equal(result.data.user.uuid, user.uuid);
    assert.equal(result.data.user.accessToken, undefined);
    assert.deepEqual(messages[0], {
      channel: 'auth:microsoft-progress',
      payload: { stage: 'xbox', message: 'Проверка Xbox Live…' },
    });

    test('Microsoft IPC forwards sanitized service diagnostics and never logs response details', async () => {
      const handlers = new Map();
      const logs = [];
      const mainFrame = {};
      const webContents = { mainFrame, isDestroyed: () => false, send() {} };
      const window = { webContents };
      const diagnostic = {
        stage: 'minecraft-services',
        httpStatus: 403,
        errorCode: 'ForbiddenOperationException',
        errorMessage: 'Invalid credentials. [скрыто]',
      };
      const services = {
        paths: {},
        logger: {
          info() {},
          warn(...args) { logs.push(args); },
          error(...args) { logs.push(args); },
        },
        accounts: { getActiveUser: () => null, logout: async () => ({ ok: true }), listUsers: () => [] },
        elyby: { getActiveUser: () => null, logout: async () => ({ ok: true }) },
        microsoft: {
          getActiveUser: () => null,
          getPublicState: () => ({ user: null, status: { stage: 'idle', busy: false } }),
          async authenticate() {
            throw Object.assign(
              new AuthProviderError('MS_MINECRAFT_AUTH', 'HTTP 403 ForbiddenOperationException'),
              { diagnostic },
            );
          },
          cancel: () => ({ cancelled: true }),
          async restore() { return null; },
          async logout() { return { ok: true }; },
        },
        authProviders: { list: () => [] },
      };
      const ipcMain = {
        handle: (channel, handler) => handlers.set(channel, handler),
        removeHandler: (channel) => handlers.delete(channel),
        on() {},
        removeListener() {},
      };
      const cleanup = registerIpc({ getWindow: () => window, services, ipcMain });
      try {
        const result = await handlers.get('auth:microsoft-login')({
          sender: webContents,
          senderFrame: mainFrame,
        });
        assert.equal(result.ok, false);
        assert.deepEqual(result.error.diagnostic, diagnostic);
        assert.ok(result.error.message.includes('HTTP 403'));
        assert.deepEqual(logs, [['ipc', 'auth:microsoft-login failed (MS_MINECRAFT_AUTH)']]);
      } finally {
        cleanup();
      }
    });

    const restored = await handlers.get('auth:microsoft-restore')(event);
    assert.equal(restored.data.user.username, user.username);

    const forbidden = await handlers.get('auth:microsoft-state')({
      sender: {},
      senderFrame: {},
    });
    assert.equal(forbidden.ok, false);
    assert.equal(forbidden.error.code, 'FORBIDDEN');

    currentWindow = null;
    const noWindow = await handlers.get('auth:microsoft-state')({
      sender: webContents,
      senderFrame: mainFrame,
    });
    assert.equal(noWindow.ok, false);
    assert.equal(noWindow.error.code, 'FORBIDDEN');
  } finally {
    cleanup();
  }
});

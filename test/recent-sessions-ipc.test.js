'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { registerIpc } = require('../src/main/Ipc');

test('recent-session IPC returns account labels but no provider credentials', async () => {
  const handlers = new Map();
  const mainFrame = {};
  const webContents = { mainFrame, isDestroyed: () => false, send() {} };
  const services = {
    paths: {},
    logger: { info() {}, warn() {}, error() {} },
    accounts: {
      getActiveUser: () => null,
      listUsers: () => [{
        id: 1,
        username: 'LocalPlayer',
        uuid: null,
        provider: 'vibelauncher',
        lastLoginAt: '2026-11-13T10:00:00.000Z',
        password: 'not-for-renderer',
      }],
    },
    elyby: {
      getActiveUser: () => null,
      getSavedPublicUser: () => ({
        id: 'elyby:uuid',
        username: 'ElyPlayer',
        uuid: 'uuid',
        provider: 'elyby',
        accessToken: 'elyby-token',
      }),
    },
    microsoft: {
      getActiveUser: () => null,
      getSavedPublicUser: () => ({
        id: 'microsoft:uuid',
        username: 'MinecraftPlayer',
        uuid: 'uuid',
        provider: 'microsoft',
        xuid: 'xuid',
        minecraftAccessToken: 'minecraft-token',
      }),
    },
    recentSessions: {
      list: () => [{
        id: 'microsoft:uuid',
        username: 'MinecraftPlayer',
        uuid: 'uuid',
        provider: 'microsoft',
        lastLoginAt: '2026-11-13T11:00:00.000Z',
        accessToken: 'session-token',
      }],
    },
    authProviders: { list: () => [] },
  };
  const ipcMain = {
    handle: (channel, handler) => handlers.set(channel, handler),
    removeHandler: (channel) => handlers.delete(channel),
    on() {},
    removeListener() {},
  };
  const cleanup = registerIpc({ getWindow: () => ({ webContents }), services, ipcMain });
  try {
    const result = await handlers.get('auth:recent-sessions')({ sender: webContents, senderFrame: mainFrame });
    assert.equal(result.ok, true);
    assert.deepEqual(result.data.sessions.map((session) => session.username), ['MinecraftPlayer', 'LocalPlayer', 'ElyPlayer']);
    assert.equal(JSON.stringify(result).includes('token'), false);
    assert.equal(JSON.stringify(result).includes('password'), false);
    assert.equal(result.data.sessions[0].minecraftAccessToken, undefined);
  } finally {
    cleanup();
  }
});

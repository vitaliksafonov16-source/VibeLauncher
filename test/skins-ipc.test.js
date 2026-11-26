'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { registerIpc } = require('../src/main/Ipc');

test('skin IPC never returns a source path or an access token', async () => {
  const handlers = new Map();
  const mainFrame = {};
  const webContents = { mainFrame, isDestroyed: () => false, send() {} };
  const window = { webContents };
  const skin = {
    id: '0123456789abcdef0123456789abcdef',
    name: 'My skin',
    width: 64,
    height: 64,
    image: 'data:image/png;base64,c2tpbg==',
    sourcePath: 'C:\\private\\skin.png',
    accessToken: 'must-not-cross-ipc',
  };
  const services = {
    paths: {},
    logger: { info() {}, warn() {}, error() {} },
    accounts: { getActiveUser: () => null, logout: async () => ({ ok: true }), listUsers: () => [] },
    elyby: { getActiveUser: () => null, logout: async () => ({ ok: true }) },
    microsoft: { getActiveUser: () => null, logout: async () => ({ ok: true }) },
    authProviders: { list: () => [] },
    skins: { list: () => [skin], remove: () => ({ removed: true }) },
  };
  const ipcMain = {
    handle: (channel, handler) => handlers.set(channel, handler),
    removeHandler: (channel) => handlers.delete(channel),
    on() {},
    removeListener() {},
  };
  const cleanup = registerIpc({ getWindow: () => window, services, ipcMain });
  try {
    const result = await handlers.get('skins:list')({ sender: webContents, senderFrame: mainFrame });
    assert.equal(result.ok, true);
    assert.equal(result.data.skins[0].accessToken, undefined);
    assert.equal(result.data.skins[0].sourcePath, undefined);
    assert.equal(JSON.stringify(result).includes('must-not-cross-ipc'), false);
    assert.equal(JSON.stringify(result).includes('C:\\private'), false);
  } finally {
    cleanup();
  }
});

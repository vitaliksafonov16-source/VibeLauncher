'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { AppPaths } = require('../src/main/AppPaths');
const { AccountSkinService } = require('../src/main/AccountSkinService');

function png(width = 64, height = 32) {
  const buffer = Buffer.alloc(24);
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(buffer);
  buffer.write('IHDR', 12, 'ascii');
  buffer.writeUInt32BE(width, 16);
  buffer.writeUInt32BE(height, 20);
  return buffer;
}

test('loads the current Ely.by skin as a data URL for the account card', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vibe-accskin-'));
  const paths = new AppPaths(root, root);
  paths.ensureBase();
  const service = new AccountSkinService({
    paths,
    http: { fetch: async () => ({ ok: true, arrayBuffer: async () => Uint8Array.from(png()).buffer }) },
    logger: { warn() {} },
    skins: null,
    skinMod: null,
    microsoft: null,
  });
  const skin = await service.getElySkin({ username: 'Tests', uuid: '00000000000000000000000000000000' });
  assert.equal(skin.provider, 'elyby');
  assert.equal(skin.width, 64);
  assert.equal(skin.height, 32);
  assert.equal(skin.image.startsWith('data:image/png;base64,'), true);
  fs.rmSync(root, { recursive: true, force: true });
});

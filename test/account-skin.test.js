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

test('local account card shows the applied or newest library skin when the selected build has none', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vibe-accskin-local-'));
  const paths = new AppPaths(root, root);
  paths.ensureBase();
  const library = [
    { id: 'newest', width: 64, height: 64, image: 'data:image/png;base64,TkVXRVNU' },
    { id: 'applied', width: 64, height: 64, image: 'data:image/png;base64,QVBQTEVFRA==' },
  ];
  let markers = { '26.3': { skinId: 'applied' } };
  const instances = paths.instancesDir(paths.defaultGameDir);
  const writeMarker = (versionId) => {
    const dir = path.join(instances, versionId);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'vibelauncher-skin.json'), JSON.stringify(markers[versionId] || {}));
  };
  writeMarker('26.3');
  const service = new AccountSkinService({
    paths,
    http: { fetch: async () => { throw new Error('offline'); } },
    logger: { warn() {} },
    skins: { list: () => library },
    skinMod: {
      getStatus: (versionId) => markers[versionId] || null,
      markerFile: (versionId) => path.join(instances, versionId, 'vibelauncher-skin.json'),
    },
    microsoft: null,
  });
  const user = { provider: 'vibelauncher', username: 'tapok___' };
  try {
    // Selected build (1.21.5) has no marker: keep the skin applied elsewhere.
    const other = await service.getAccountSkin({ user, versionId: '1.21.5', gameDir: paths.defaultGameDir });
    assert.equal(other.id, 'applied');

    // A marker on the selected build wins.
    markers = { '26.3': { skinId: 'applied' }, '1.21.5': { skinId: 'newest' } };
    writeMarker('1.21.5');
    const own = await service.getAccountSkin({ user, versionId: '1.21.5', gameDir: paths.defaultGameDir });
    assert.equal(own.id, 'newest');

    // Fresh library with nothing applied yet previews the newest import.
    markers = {};
    const preview = await service.getAccountSkin({ user, versionId: '26.3', gameDir: paths.defaultGameDir });
    assert.equal(preview.id, 'newest');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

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

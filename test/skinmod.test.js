'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { AppPaths } = require('../src/main/AppPaths');
const { SkinManager } = require('../src/main/SkinManager');
const { SkinModManager } = require('../src/main/SkinModManager');

function png(width = 64, height = 64) {
  const buffer = Buffer.alloc(24);
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(buffer);
  buffer.write('IHDR', 12, 'ascii');
  buffer.writeUInt32BE(width, 16);
  buffer.writeUInt32BE(height, 20);
  return buffer;
}

test('installs CustomSkinLoader and a local skin into the selected instance', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vibe-skinmod-'));
  const paths = new AppPaths(root, root);
  paths.ensureBase();
  paths.ensureInstance('1.20.4', root);
  const appRoot = path.join(root, 'app');
  fs.mkdirSync(path.join(appRoot, 'resources', 'skinmod'), { recursive: true });
  fs.writeFileSync(path.join(appRoot, 'resources', 'skinmod', 'CustomSkinLoader_Universal-15.1.jar'), 'jar');
  const source = path.join(root, 'skin.png');
  fs.writeFileSync(source, png());
  const skins = new SkinManager({ paths });
  const skin = skins.import(source);
  const manager = new SkinModManager({
    paths,
    skins,
    loaders: { getFabric: () => ({ loaderVersion: '0.16.10' }), getForge: () => null },
    installManager: { getStatus: () => ({ state: 'installed' }) },
    logger: { info() {}, warn() {} },
    appRoot,
  });
  const result = await manager.install({ versionId: '1.20.4', gameDir: root, skinId: skin.id, username: 'TestUser' });
  assert.equal(result.loader, 'fabric');
  assert.equal(fs.existsSync(path.join(root, 'instances', '1.20.4', 'mods', 'CustomSkinLoader_Universal-15.1.jar')), true);
  assert.equal(fs.existsSync(path.join(root, 'instances', '1.20.4', 'CustomSkinLoader', 'LocalSkin', 'skins', 'TestUser.png')), true);
  const applied = manager.ensureApplied({ versionId: '1.20.4', gameDir: root, username: 'OtherUser' });
  assert.equal(fs.existsSync(path.join(root, 'instances', '1.20.4', 'CustomSkinLoader', 'LocalSkin', 'skins', 'OtherUser.png')), true);
  assert.equal(Boolean(applied), true);
  fs.rmSync(root, { recursive: true, force: true });
});

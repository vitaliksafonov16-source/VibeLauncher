'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { AppPaths } = require('../src/main/AppPaths');
const { SkinManager } = require('../src/main/SkinManager');

function png(width = 64, height = 64) {
  const buffer = Buffer.alloc(24);
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(buffer);
  buffer.write('IHDR', 12, 'ascii');
  buffer.writeUInt32BE(width, 16);
  buffer.writeUInt32BE(height, 20);
  return buffer;
}

test('imports, lists, reads and removes custom PNG skins regardless of size', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vibe-skins-'));
  const paths = new AppPaths(root, root);
  paths.ensureBase();
  const manager = new SkinManager({ paths });
  const source = path.join(root, 'My-Skin.png');
  fs.writeFileSync(source, png(1024, 512));
  try {
    const skin = manager.import(source);
    assert.equal(skin.name, 'My-Skin');
    assert.equal(skin.width, 1024);
    assert.equal(skin.height, 512);
    assert.equal(skin.image.startsWith('data:image/png;base64,'), true);
    assert.equal(manager.list()[0].name, skin.name);
    assert.deepEqual(manager.read(skin.id), png(1024, 512));
    assert.deepEqual(manager.remove(skin.id), { removed: true });
    assert.deepEqual(manager.list(), []);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('rejects non-PNG and invalid PNG metadata', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vibe-skins-invalid-'));
  const paths = new AppPaths(root, root);
  paths.ensureBase();
  const manager = new SkinManager({ paths });
  const invalid = path.join(root, 'invalid.png');
  fs.writeFileSync(invalid, Buffer.from('not a PNG'));
  try {
    assert.throws(() => manager.import(invalid), /PNG/i);
    fs.writeFileSync(invalid, png(0, 0));
    assert.throws(() => manager.import(invalid), /размеры/i);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

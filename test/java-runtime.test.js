'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { moveDirectory } = require('../src/main/JavaManager');

function fixtureTree() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vibe-java-move-'));
  const source = path.join(root, 'extract');
  fs.mkdirSync(path.join(source, 'bin'), { recursive: true });
  fs.writeFileSync(path.join(source, 'bin', 'java.exe'), 'binary');
  fs.writeFileSync(path.join(source, 'release'), 'JAVA_VERSION="21"');
  return { root, source, target: path.join(root, 'temurin-21'), cleanup: () => fs.rmSync(root, { recursive: true, force: true }) };
}

test('moves an extracted runtime with a plain rename when possible', async () => {
  const f = fixtureTree();
  try {
    await moveDirectory(f.source, f.target);
    assert.ok(fs.existsSync(path.join(f.target, 'bin', 'java.exe')));
    assert.equal(fs.existsSync(f.source), false);
  } finally {
    f.cleanup();
  }
});

test('falls back to a recursive copy when the runtime directory is locked (OneDrive)', async () => {
  const f = fixtureTree();
  const original = fs.renameSync;
  fs.renameSync = () => {
    const error = new Error('EPERM: operation not permitted, rename');
    error.code = 'EPERM';
    throw error;
  };
  try {
    await moveDirectory(f.source, f.target);
    assert.ok(fs.existsSync(path.join(f.target, 'bin', 'java.exe')));
    assert.equal(fs.readFileSync(path.join(f.target, 'release'), 'utf8'), 'JAVA_VERSION="21"');
    assert.equal(fs.existsSync(f.source), false);
  } finally {
    fs.renameSync = original;
    f.cleanup();
  }
});

test('rejects an archive without bin/java.exe', async () => {
  const f = fixtureTree();
  try {
    fs.rmSync(path.join(f.source, 'bin', 'java.exe'));
    await assert.rejects(() => moveDirectory(f.source, f.target), /bin\/java\.exe/);
  } finally {
    f.cleanup();
  }
});

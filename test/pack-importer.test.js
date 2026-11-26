'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const AdmZip = require('adm-zip');
const { AppPaths } = require('../src/main/AppPaths');
const { PackImporter } = require('../src/main/PackImporter');

test('imports a .mcpack archive into the selected instance', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vibe-pack-'));
  const paths = new AppPaths(root, root);
  paths.ensureBase();
  paths.ensureInstance('1.20.4', root);
  const archive = new AdmZip();
  archive.addFile('mods/example.jar', Buffer.from('jar'));
  archive.addFile('config/example.txt', Buffer.from('config'));
  const file = path.join(root, 'pack.mcpack');
  archive.writeZip(file);
  const importer = new PackImporter({ paths, http: {}, logger: { info() {}, warn() {} } });
  const result = await importer.importFile(file, { versionId: '1.20.4', gameDir: root });
  assert.equal(result.type, 'mcpack');
  assert.equal(fs.existsSync(path.join(root, 'instances', '1.20.4', 'mods', 'example.jar')), true);
  assert.equal(fs.existsSync(path.join(root, 'instances', '1.20.4', 'config', 'example.txt')), true);
  fs.rmSync(root, { recursive: true, force: true });
});

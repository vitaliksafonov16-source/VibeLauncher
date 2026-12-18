'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const AdmZip = require('adm-zip');
const { AppPaths } = require('../src/main/AppPaths');
const { BuildManager } = require('../src/main/BuildManager');
const { ModpackService, readMrpackIndex, loaderFromDependencies } = require('../src/main/ModpackService');
const { PackImporter } = require('../src/main/PackImporter');

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vibe-builds-'));
  const paths = new AppPaths(root, root);
  paths.ensureBase();
  const logger = { info() {}, warn() {}, error() {} };
  const builds = new BuildManager({ paths, logger, installManager: null });
  return { root, paths, logger, builds, cleanup: () => fs.rmSync(root, { recursive: true, force: true }) };
}

test('BuildManager allocates unique slugs, persists manifests and removes builds', () => {
  const f = fixture();
  try {
    const first = f.builds.allocate('Мой модпак', f.root);
    assert.equal(first.id, 'moy-modpak');
    f.builds.save({ id: first.id, name: 'Мой модпак', baseVersion: '1.20.4', loader: 'fabric', loaderVersion: '0.15.11' }, f.root);
    const second = f.builds.allocate('Мой модпак', f.root);
    assert.equal(second.id, 'moy-modpak-2');
    f.builds.save({ id: second.id, name: 'Мой модпак', baseVersion: '1.20.1', loader: 'forge', loaderVersion: '47.2.0' }, f.root);

    const list = f.builds.list(f.root);
    assert.deepEqual(list.map((item) => item.id).sort(), ['moy-modpak', 'moy-modpak-2']);
    const manifest = JSON.parse(fs.readFileSync(path.join(f.root, 'instances', first.id, 'vibelauncher-build.json'), 'utf8'));
    assert.equal(manifest.baseVersion, '1.20.4');
    assert.equal(manifest.loader, 'fabric');
    assert.equal(f.builds.resolve(first.id, f.root).baseVersion, '1.20.4');
    assert.equal(f.builds.resolve('1.20.4', f.root), null);

    const loaderFile = path.join(f.root, 'instances', first.id, 'vibelauncher-loader.json');
    fs.writeFileSync(loaderFile, JSON.stringify({ loader: 'fabric', loaderVersion: '0.16.10', profile: { mainClass: 'net.fabricmc.loader.impl.launch.knot.KnotClient' } }));
    assert.equal(f.builds.loaderInfo(first.id, f.root).loaderVersion, '0.16.10');

    const removed = f.builds.remove(first.id, f.root);
    assert.equal(removed.removed, true);
    assert.equal(fs.existsSync(path.join(f.root, 'instances', first.id)), false);
    assert.deepEqual(f.builds.list(f.root).map((item) => item.id), ['moy-modpak-2']);
  } finally {
    f.cleanup();
  }
});

test('BuildManager migrates legacy instances/packs folders into build instances', () => {
  const f = fixture();
  try {
    const legacyRoot = path.join(f.root, 'instances', 'packs', 'Old Pack');
    fs.mkdirSync(path.join(legacyRoot, 'mods'), { recursive: true });
    fs.writeFileSync(path.join(legacyRoot, 'pack.json'), JSON.stringify({
      name: 'Old Fabric Pack',
      baseVersion: '1.20.1',
      projectId: 'old-project',
      createdAt: '2026-01-02T03:04:05.000Z',
    }));
    const jar = new AdmZip();
    jar.addFile('fabric.mod.json', Buffer.from('{}'));
    jar.writeZip(path.join(legacyRoot, 'mods', 'example.jar'));

    const list = f.builds.list(f.root);
    assert.equal(list.length, 1);
    assert.equal(list[0].id, 'old-fabric-pack');
    assert.equal(list[0].migratedFrom, 'Old Pack');
    assert.equal(list[0].projectId, 'old-project');
    assert.equal(list[0].loader, 'fabric');
    const dir = path.join(f.root, 'instances', 'old-fabric-pack');
    assert.equal(fs.existsSync(path.join(dir, 'vibelauncher-build.json')), true);
    assert.equal(fs.existsSync(path.join(dir, 'mods', 'example.jar')), true);
    assert.equal(fs.existsSync(path.join(dir, 'pack.json')), false);
    assert.equal(fs.existsSync(path.join(f.root, 'instances', 'packs')), false);
  } finally {
    f.cleanup();
  }
});

test('loaderFromDependencies resolves Fabric and Forge and rejects NeoForge/Quilt', () => {
  assert.deepEqual(loaderFromDependencies({ minecraft: '1.20.4', 'fabric-loader': '0.15.11' }), { loader: 'fabric', loaderVersion: '0.15.11' });
  assert.deepEqual(loaderFromDependencies({ minecraft: '1.20.1', forge: '47.2.0' }), { loader: 'forge', loaderVersion: '47.2.0' });
  assert.deepEqual(loaderFromDependencies({ minecraft: '1.20.4' }), { loader: 'vanilla', loaderVersion: null });
  assert.throws(() => loaderFromDependencies({ neoforge: '20.4.1' }), /NeoForge/);
  assert.throws(() => loaderFromDependencies({ 'quilt-loader': '0.25.0' }), /Quilt/);
});

test('readMrpackIndex reads base version, loader and name from modrinth.index.json', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vibe-mrpack-'));
  try {
    const archive = new AdmZip();
    archive.addFile('modrinth.index.json', Buffer.from(JSON.stringify({
      name: 'Fresh Pack',
      dependencies: { minecraft: '1.21.1', 'fabric-loader': '0.16.5' },
      files: [{ path: 'mods/a.jar', downloads: ['https://example.invalid/a.jar'], fileSize: 1 }],
    })));
    const file = path.join(root, 'pack.mrpack');
    archive.writeZip(file);
    const index = readMrpackIndex(file);
    assert.equal(index.name, 'Fresh Pack');
    assert.equal(index.baseVersion, '1.21.1');
    assert.equal(index.loader, 'fabric');
    assert.equal(index.loaderVersion, '0.16.5');
    assert.equal(index.files, 1);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('ModpackService imports a .mrpack as a separate Fabric build in its own instance folder', async () => {
  const f = fixture();
  try {
    const archive = new AdmZip();
    archive.addFile('modrinth.index.json', Buffer.from(JSON.stringify({
      name: 'Fresh Pack',
      versionId: '1.0.0',
      dependencies: { minecraft: '1.20.4', 'fabric-loader': '0.15.11' },
      files: [],
    })));
    archive.addFile('overrides/mods/local.jar', Buffer.from('local mod bytes'));
    archive.addFile('overrides/config/example.toml', Buffer.from('key = true'));
    const file = path.join(f.root, 'Fresh Pack.mrpack');
    archive.writeZip(file);

    const loaderCalls = [];
    const progressEvents = [];
    const service = new ModpackService({
      paths: f.paths,
      logger: f.logger,
      packImporter: new PackImporter({ paths: f.paths, http: {}, logger: f.logger }),
      buildManager: f.builds,
      installManager: {
        getStatus: () => ({ state: 'installed' }),
        install: async () => { throw new Error('base Minecraft should already be installed'); },
      },
      loaderManager: {
        installFabric: async (versionId, gameDir, onProgress, options) => {
          loaderCalls.push({ versionId, gameDir, options });
          onProgress?.({ stage: 'fabric', message: 'Fabric installed', percent: 100 });
          return { loaderVersion: '0.15.11' };
        },
        installForge: async () => { throw new Error('not expected'); },
      },
      versionManager: { versions: [{ id: '1.20.4' }], find: (id) => (id === '1.20.4' ? { id } : null) },
      settings: { get: () => ({ memoryMb: 4096 }) },
    });

    const result = await service.importFile({
      file,
      gameDir: f.root,
      source: 'mrpack',
      onProgress: (data) => progressEvents.push(data),
    });
    assert.equal(result.separate, true);
    assert.equal(result.baseVersion, '1.20.4');
    assert.equal(result.loader, 'fabric');
    assert.equal(result.name, 'Fresh Pack');
    assert.equal(loaderCalls.length, 1);
    assert.equal(loaderCalls[0].versionId, result.buildId);

    const instanceDir = path.join(f.root, 'instances', result.buildId);
    assert.equal(fs.existsSync(path.join(instanceDir, 'mods', 'local.jar')), true);
    assert.equal(fs.existsSync(path.join(instanceDir, 'config', 'example.toml')), true);
    const manifest = JSON.parse(fs.readFileSync(path.join(instanceDir, 'vibelauncher-build.json'), 'utf8'));
    assert.equal(manifest.id, result.buildId);
    assert.equal(manifest.baseVersion, '1.20.4');
    assert.equal(manifest.loader, 'fabric');
    assert.equal(manifest.loaderVersion, '0.15.11');
    assert.equal(manifest.source, 'mrpack');
    assert.ok(progressEvents.some((event) => event.stage === 'done' && event.percent === 100));
    assert.equal(f.builds.resolve(result.buildId, f.root).name, 'Fresh Pack');
  } finally {
    f.cleanup();
  }
});

test('ModpackService installs missing base Minecraft and pinned Forge in a separate build', async () => {
  const f = fixture();
  try {
    const archive = new AdmZip();
    archive.addFile('modrinth.index.json', Buffer.from(JSON.stringify({
      name: 'Forge Pack',
      dependencies: { minecraft: '1.20.1', forge: '47.2.0' },
      files: [],
    })));
    archive.addFile('overrides/mods/example.jar', Buffer.from('jar'));
    const file = path.join(f.root, 'Forge Pack.mrpack');
    archive.writeZip(file);

    let baseInstalled = false;
    const forgeCalls = [];
    const service = new ModpackService({
      paths: f.paths,
      logger: f.logger,
      packImporter: new PackImporter({ paths: f.paths, http: {}, logger: f.logger }),
      buildManager: f.builds,
      installManager: {
        getStatus: () => (baseInstalled ? { state: 'installed' } : { state: 'not-installed' }),
        install: async ({ versionId }) => {
          assert.equal(versionId, '1.20.1');
          baseInstalled = true;
          return { ok: true };
        },
      },
      loaderManager: {
        installFabric: async () => { throw new Error('not expected'); },
        installForge: async (options) => {
          forgeCalls.push(options.versionId);
          return { loaderVersion: '47.2.0' };
        },
      },
      versionManager: { versions: [{ id: '1.20.1' }], find: (id) => (id === '1.20.1' ? { id } : null) },
      settings: { get: () => ({ memoryMb: 4096 }) },
    });

    const result = await service.importFile({ file, gameDir: f.root });
    assert.equal(result.loader, 'forge');
    assert.equal(result.baseVersion, '1.20.1');
    assert.equal(baseInstalled, true);
    assert.equal(forgeCalls[0], result.buildId);
    assert.equal(fs.existsSync(path.join(f.root, 'instances', result.buildId, 'mods', 'example.jar')), true);
    assert.equal(f.builds.resolve(result.buildId, f.root).loaderVersion, '47.2.0');
  } finally {
    f.cleanup();
  }
});

test('pixel covers are deterministic, bundled for built-ins and safe SVG data URLs', async () => {
  const covers = await import(pathToFileURL(path.join(__dirname, '..', 'ui', 'js', 'covers.mjs')).href);
  const builtin = covers.coverForTrack({ id: '01-menu-of-tomorrow.mp3', title: 'Menu of Tomorrow', artist: 'VibeLauncher' });
  assert.equal(builtin.kind, 'builtin');
  assert.equal(builtin.dataUrl.startsWith('data:image/svg+xml;base64,'), true);
  const svg = Buffer.from(builtin.dataUrl.split(',')[1], 'base64').toString('utf8');
  assert.match(svg, /shape-rendering="crispEdges"/);
  assert.equal(/<script/i.test(svg), false);
  assert.equal(covers.coverForTrack({ id: '01-menu-of-tomorrow.mp3', title: 'Menu of Tomorrow' }).dataUrl, builtin.dataUrl);
  assert.notEqual(
    covers.coverForTrack({ id: 'custom.mp3', title: 'First Track', artist: 'A' }).dataUrl,
    covers.coverForTrack({ id: 'custom.mp3', title: 'Second Track', artist: 'A' }).dataUrl,
  );
  const smtc = covers.coverForSmtc({ thumbnail: 'data:image/png;base64,AAAA', source: 'ru.yandex.desktop.music' });
  assert.equal(smtc.kind, 'artwork');
  assert.equal(smtc.dataUrl, 'data:image/png;base64,AAAA');
});

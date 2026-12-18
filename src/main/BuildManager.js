'use strict';

const fs = require('node:fs');
const path = require('node:path');
const AdmZip = require('adm-zip');
const { ensureDir, readJson, writeJsonAtomic } = require('./Util');

const BUILD_FILE = 'vibelauncher-build.json';
const LOADER_FILE = 'vibelauncher-loader.json';
const FOLDERS = ['mods', 'shaderpacks', 'resourcepacks', 'saves', 'config', 'logs'];

const TRANSLIT = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y',
  к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f',
  х: 'h', ц: 'c', ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
};

function slugify(value, fallback = 'modpack') {
  const raw = String(value || '').toLowerCase().split('').map((char) => TRANSLIT[char] ?? char).join('');
  const slug = raw
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 42)
    .replace(/-+$/g, '');
  return slug || fallback;
}

function detectArchiveLoader(modsDir) {
  let fabric = 0;
  let forge = 0;
  try {
    for (const name of fs.readdirSync(modsDir)) {
      if (!name.toLowerCase().endsWith('.jar')) continue;
      try {
        const zip = new AdmZip(path.join(modsDir, name));
        if (zip.getEntry('fabric.mod.json')) fabric++;
        if (zip.getEntry('META-INF/mods.toml') || zip.getEntry('META-INF/neoforge.mods.toml')) forge++;
      } catch {}
    }
  } catch {}
  if (fabric && !forge) return 'fabric';
  if (forge && !fabric) return 'forge';
  if (fabric) return 'fabric';
  if (forge) return 'forge';
  return 'vanilla';
}

class BuildManager {
  constructor({ paths, logger, installManager }) {
    this.paths = paths;
    this.logger = logger;
    this.installManager = installManager;
  }

  manifestFile(buildId, gameDir) {
    return path.join(this.paths.instanceDir(buildId, gameDir), BUILD_FILE);
  }

  loaderFile(buildId, gameDir) {
    return path.join(this.paths.instanceDir(buildId, gameDir), LOADER_FILE);
  }

  get(buildId, gameDir) {
    if (!buildId) return null;
    try {
      const data = readJson(this.manifestFile(buildId, gameDir), null);
      if (!data || typeof data !== 'object' || !data.baseVersion) return null;
      return { ...data, id: buildId };
    } catch {
      return null;
    }
  }

  resolve(versionId, gameDir) {
    return this.get(versionId, gameDir);
  }

  save(build, gameDir) {
    if (!build?.id || !build?.baseVersion) throw new Error('Некорректное описание отдельной сборки.');
    const dir = this.paths.instanceDir(build.id, gameDir);
    ensureDir(dir);
    for (const folder of FOLDERS) ensureDir(path.join(dir, folder));
    const manifest = {
      format: 1,
      ...build,
      updatedAt: new Date().toISOString(),
    };
    writeJsonAtomic(this.manifestFile(build.id, gameDir), manifest);
    return manifest;
  }

  allocate(name, gameDir) {
    const slug = slugify(name) || 'modpack';
    let id = slug;
    let index = 2;
    while (id === 'packs' || fs.existsSync(this.paths.instanceDir(id, gameDir))) {
      id = `${slug}-${index++}`;
    }
    return { id, dir: this.paths.instanceDir(id, gameDir) };
  }

  loaderInfo(buildId, gameDir) {
    try {
      const data = readJson(this.loaderFile(buildId, gameDir), null);
      if (data?.loader) return data;
    } catch {}
    return null;
  }

  migrateLegacy(gameDir) {
    const packsRoot = path.join(this.paths.instancesDir(gameDir), 'packs');
    if (!fs.existsSync(packsRoot)) return;
    let entries = [];
    try { entries = fs.readdirSync(packsRoot, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const source = path.join(packsRoot, entry.name);
      let meta = null;
      try { meta = readJson(path.join(source, 'pack.json'), null); } catch {}
      if (!meta?.baseVersion) continue;
      try {
        const name = meta.name || entry.name;
        const { id, dir } = this.allocate(name, gameDir);
        let moved = false;
        try {
          fs.renameSync(source, dir);
          moved = true;
        } catch {}
        if (!moved) {
          fs.cpSync(source, dir, { recursive: true });
          fs.rmSync(source, { recursive: true, force: true });
        }
        this.save({
          format: 1,
          id,
          name,
          baseVersion: String(meta.baseVersion),
          loader: detectArchiveLoader(path.join(dir, 'mods')),
          loaderVersion: null,
          source: meta.projectId ? 'modrinth' : 'mrpack',
          projectId: meta.projectId || null,
          modrinthVersionId: meta.modrinthVersionId || null,
          iconUrl: meta.iconUrl || null,
          createdAt: meta.createdAt || new Date().toISOString(),
          migratedFrom: entry.name,
        }, gameDir);
        try { fs.rmSync(path.join(dir, 'pack.json'), { force: true }); } catch {}
        this.logger?.info('builds', `Migrated legacy modpack ${entry.name} -> ${id}`);
      } catch (error) {
        this.logger?.warn('builds', `Could not migrate legacy modpack ${entry.name}: ${error.message}`);
      }
    }
    try {
      if (fs.existsSync(packsRoot) && fs.readdirSync(packsRoot).length === 0) fs.rmdirSync(packsRoot);
    } catch {}
  }

  list(gameDir) {
    this.migrateLegacy(gameDir);
    const root = this.paths.instancesDir(gameDir);
    const builds = [];
    let entries = [];
    try { entries = fs.readdirSync(root, { withFileTypes: true }); } catch { return builds; }
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name === 'packs') continue;
      const build = this.get(entry.name, gameDir);
      if (build) builds.push(build);
    }
    return builds.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')) || a.id.localeCompare(b.id));
  }

  remove(buildId, gameDir) {
    const build = this.get(buildId, gameDir);
    if (!build) return { removed: false };
    fs.rmSync(this.paths.instanceDir(buildId, gameDir), { recursive: true, force: true });
    return { removed: true, id: buildId, name: build.name || buildId };
  }

  path(buildId, gameDir) {
    const build = this.get(buildId, gameDir);
    if (!build) return null;
    return this.paths.instanceDir(buildId, gameDir);
  }
}

module.exports = { BuildManager, BUILD_FILE, LOADER_FILE, slugify };

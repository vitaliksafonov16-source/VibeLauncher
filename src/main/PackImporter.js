'use strict';

const fs = require('node:fs');
const path = require('node:path');
const AdmZip = require('adm-zip');
const { ensureDir, writeJsonAtomic } = require('./Util');

const ALLOWED_ROOTS = new Set(['mods', 'resourcepacks', 'shaderpacks', 'config', 'saves', 'defaultconfigs', 'datapacks']);

class PackImporter {
  constructor({ paths, http, logger }) {
    this.paths = paths;
    this.http = http;
    this.logger = logger;
  }

  safeTarget(root, relative) {
    const target = path.resolve(root, relative);
    if (target !== root && !target.startsWith(root + path.sep)) throw new Error('Архив содержит недопустимый путь.');
    return target;
  }

  async saveEntry(entry, root, stripPrefix = '') {
    let name = entry.entryName.replace(/\\/g, '/');
    if (stripPrefix && name.startsWith(stripPrefix)) name = name.slice(stripPrefix.length);
    if (!name || name.endsWith('/')) return false;
    const rootName = name.split('/')[0];
    if (!ALLOWED_ROOTS.has(rootName)) return false;
    const target = this.safeTarget(root, name);
    await fs.promises.mkdir(path.dirname(target), { recursive: true });
    await fs.promises.writeFile(target, entry.getData());
    return true;
  }

  async importMrpack(zip, root, meta) {
    const indexEntry = zip.getEntry('modrinth.index.json');
    if (!indexEntry) throw new Error('В .mrpack нет modrinth.index.json.');
    const index = JSON.parse(zip.readAsText(indexEntry));
    let count = 0;
    for (const file of index.files || []) {
      const relative = String(file.path || '').replace(/\\/g, '/');
      if (!relative || relative.startsWith('/') || relative.includes('..')) continue;
      const target = this.safeTarget(root, relative);
      const download = (file.downloads || [])[0];
      if (!download) continue;
      ensureDir(path.dirname(target));
      await this.http.download(download, target, { sha1: file.hashes?.sha1, size: file.fileSize });
      count++;
    }
    for (const prefix of ['overrides/', 'client-overrides/']) {
      for (const entry of zip.getEntries()) {
        if (entry.isDirectory || !entry.entryName.startsWith(prefix)) continue;
        if (await this.saveEntry(entry, root, prefix)) count++;
      }
    }
    writeJsonAtomic(path.join(root, 'vibelauncher-pack.json'), {
      name: index.name || meta.name || path.basename(meta.file),
      versionId: meta.versionId,
      type: 'mrpack',
      importedAt: new Date().toISOString(),
      files: count,
    });
    return { type: 'mrpack', files: count, name: index.name || meta.name || path.basename(meta.file) };
  }

  async importArchive(zip, file, root, meta) {
    const names = zip.getEntries().map((entry) => entry.entryName.replace(/\\/g, '/'));
    const manifestEntry = zip.getEntry('manifest.json');
    let manifest = null;
    if (manifestEntry) {
      try { manifest = JSON.parse(zip.readAsText(manifestEntry)); } catch {}
    }
    const isBedrock = Boolean(manifest?.header || manifest?.modules);
    const hasJavaFiles = names.some((name) => /^(mods|config|resourcepacks|shaderpacks|saves|defaultconfigs)\//i.test(name));
    let count = 0;
    if (hasJavaFiles) {
      let processed = 0;
      for (const entry of zip.getEntries()) {
        if (!entry.isDirectory && await this.saveEntry(entry, root)) count++;
        if (++processed % 24 === 0) await new Promise((resolve) => setImmediate(resolve));
      }
    } else if (isBedrock || names.includes('pack.mcmeta') || names.some((name) => name.startsWith('assets/'))) {
      const dir = path.join(root, 'resourcepacks');
      ensureDir(dir);
      const base = String(manifest?.header?.name || path.basename(file, path.extname(file))).replace(/[\\/:*?"<>|]/g, '_');
      await fs.promises.copyFile(file, path.join(dir, `${base}.zip`));
      count = 1;
    } else {
      throw new Error('Неизвестный формат .mcpack: нет mods/config/resourcepacks и нет manifest.json.');
    }
    writeJsonAtomic(path.join(root, 'vibelauncher-pack.json'), {
      name: manifest?.header?.name || path.basename(file),
      versionId: meta.versionId,
      type: isBedrock ? 'mcpack-bedrock' : 'mcpack',
      importedAt: new Date().toISOString(),
      files: count,
    });
    return { type: isBedrock ? 'mcpack-bedrock' : 'mcpack', files: count, name: manifest?.header?.name || path.basename(file) };
  }

  async importFile(file, { versionId, gameDir, instanceDir = null }) {
    if (!versionId) throw new Error('Сначала выберите установленную сборку.');
    if (!fs.existsSync(file)) throw new Error('Файл пакета не найден.');
    const root = instanceDir || this.paths.instanceDir(versionId, gameDir);
    ensureDir(root);
    let zip;
    try { zip = new AdmZip(file); } catch { throw new Error('Это не ZIP-архив .mcpack/.mrpack.'); }
    const names = zip.getEntries().map((entry) => entry.entryName.replace(/\\/g, '/'));
    if (names.includes('modrinth.index.json')) {
      return this.importMrpack(zip, root, { versionId, file });
    }
    if (/\.mrpack$/i.test(file)) throw new Error('В .mrpack нет modrinth.index.json.');
    return this.importArchive(zip, file, root, { versionId });
  }
}

module.exports = { PackImporter };

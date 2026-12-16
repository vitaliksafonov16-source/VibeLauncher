'use strict';

const AdmZip = require('adm-zip');
const fs = require('node:fs');
const path = require('node:path');
const { ensureDir } = require('./Util');

function isExcluded(entryName, excludes) {
  const normalized = entryName.replace(/\\/g, '/');
  return excludes.some((prefix) => normalized === prefix || normalized.startsWith(prefix));
}

function extractZip(zipFile, destDir, { exclude = [], flatten = false } = {}) {
  ensureDir(destDir);
  const zip = new AdmZip(zipFile);
  const root = path.resolve(destDir);
  for (const entry of zip.getEntries()) {
    if (entry.isDirectory) continue;
    const name = entry.entryName.replace(/\\/g, '/');
    if (isExcluded(name, exclude)) continue;
    const relative = flatten ? path.posix.basename(name) : name;
    if (!relative || relative === '.' || relative === '..') continue;
    const target = path.resolve(root, relative);
    if (target !== root && !target.startsWith(root + path.sep)) continue;
    ensureDir(path.dirname(target));
    fs.writeFileSync(target, entry.getData());
  }
  return destDir;
}

function listZipTopLevel(zipFile) {
  const zip = new AdmZip(zipFile);
  const names = new Set();
  for (const entry of zip.getEntries()) {
    const name = entry.entryName.replace(/\\/g, '/');
    if (name.includes('/')) names.add(name.split('/')[0]);
  }
  return [...names];
}

// Async extraction yields to the event loop between chunks of entries so a large
// modpack does not freeze the launcher window while it is unpacked.
async function extractZipAsync(zipFile, destDir, { exclude = [], flatten = false } = {}) {
  ensureDir(destDir);
  const zip = new AdmZip(zipFile);
  const root = path.resolve(destDir);
  let processed = 0;
  for (const entry of zip.getEntries()) {
    if (entry.isDirectory) continue;
    const name = entry.entryName.replace(/\\/g, '/');
    if (isExcluded(name, exclude)) continue;
    const relative = flatten ? path.posix.basename(name) : name;
    if (!relative || relative === '.' || relative === '..') continue;
    const target = path.resolve(root, relative);
    if (target !== root && !target.startsWith(root + path.sep)) continue;
    await fs.promises.mkdir(path.dirname(target), { recursive: true });
    await fs.promises.writeFile(target, entry.getData());
    if (++processed % 24 === 0) await new Promise((resolve) => setImmediate(resolve));
  }
  return destDir;
}

module.exports = { extractZip, extractZipAsync, listZipTopLevel };

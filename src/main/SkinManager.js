'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { readJson, writeJsonAtomic } = require('./Util');

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

function inspectPng(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 24
      || !buffer.subarray(0, 8).equals(PNG_SIGNATURE)
      || buffer.toString('ascii', 12, 16) !== 'IHDR') {
    throw new Error('Выберите корректный PNG-файл скина.');
  }
  const width = buffer.readUInt32BE(16);
  const height = buffer.readUInt32BE(20);
  if (width <= 0 || height <= 0) {
    throw new Error('Размеры PNG-скина должны быть больше 0.');
  }
  return { width, height };
}

class SkinManager {
  constructor({ paths }) {
    this.paths = paths;
    fs.mkdirSync(paths.skinsDir, { recursive: true });
  }

  import(filePath) {
    if (typeof filePath !== 'string' || !filePath) throw new Error('Не выбран PNG-файл.');
    const stat = fs.statSync(filePath);
    if (!stat.isFile()) {
      throw new Error('Выберите PNG-файл скина.');
    }
    const bytes = fs.readFileSync(filePath);
    const dimensions = inspectPng(bytes);
    const id = crypto.randomBytes(16).toString('hex');
    fs.writeFileSync(this.paths.skinFile(id), bytes, { flag: 'wx', mode: 0o600 });
    const basename = path.basename(filePath, path.extname(filePath)).replace(/[<>:"/\\|?*\x00-\x1f]/g, '').trim();
    const name = (basename || 'Мой скин').slice(0, 48);
    writeJsonAtomic(this.metadataFile(id), { name, ...dimensions });
    return {
      id,
      name,
      ...dimensions,
      image: `data:image/png;base64,${bytes.toString('base64')}`,
    };
  }

  list() {
    const skins = [];
    for (const name of fs.readdirSync(this.paths.skinsDir)) {
      if (!/^[0-9a-f]{32}\.png$/i.test(name)) continue;
      const id = name.slice(0, -4);
      const file = this.paths.skinFile(id);
      try {
        const bytes = fs.readFileSync(file);
        const dimensions = inspectPng(bytes);
        const metadata = readJson(this.metadataFile(id), null);
        skins.push({
          id,
          name: typeof metadata?.name === 'string' ? metadata.name : 'Мой скин',
          ...dimensions,
          image: `data:image/png;base64,${bytes.toString('base64')}`,
          modifiedAt: fs.statSync(file).mtime.toISOString(),
        });
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
    }
    return skins.sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
  }

  read(id) {
    const file = this.paths.skinFile(id);
    const bytes = fs.readFileSync(file);
    inspectPng(bytes);
    return bytes;
  }

  remove(id) {
    fs.rmSync(this.paths.skinFile(id), { force: true });
    fs.rmSync(this.metadataFile(id), { force: true });
    return { removed: true };
  }

  metadataFile(id) {
    return path.join(this.paths.skinsDir, `${id}.json`);
  }
}

module.exports = { SkinManager, inspectPng };

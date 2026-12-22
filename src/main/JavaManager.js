'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { ensureDir, formatBytes } = require('./Util');
const { extractZipAsync } = require('./Archive');

const JAVA_EXE = 'java.exe';

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isLockError(error) {
  return Boolean(error) && ['EPERM', 'EACCES', 'EBUSY', 'EEXIST', 'ENOTEMPTY'].includes(error.code);
}

// Moving a freshly extracted runtime is the most fragile step on Windows:
// OneDrive, Defender and the indexer briefly lock directories, so a plain
// rename() throws EPERM. Retry it and fall back to a recursive copy.
async function moveDirectory(source, target) {
  try { fs.rmSync(target, { recursive: true, force: true }); } catch {}
  let lastError = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      fs.renameSync(source, target);
      lastError = null;
      break;
    } catch (error) {
      lastError = error;
      if (!isLockError(error)) break;
      await delay(150 * (attempt + 1));
    }
  }
  if (lastError) {
    try {
      fs.cpSync(source, target, { recursive: true, force: true });
      fs.rmSync(source, { recursive: true, force: true });
      lastError = null;
    } catch (copyError) {
      lastError = copyError;
    }
  }
  if (lastError) throw lastError;
  if (!fs.existsSync(path.join(target, 'bin', JAVA_EXE))) {
    throw new Error('Распакованная Java не содержит bin/java.exe.');
  }
}

function probeJava(javaPath) {
  return new Promise((resolve, reject) => {
    execFile(javaPath, ['-version'], {
      timeout: 15000,
      windowsHide: true,
      maxBuffer: 1024 * 1024,
      encoding: 'utf8',
    }, (error, stdout, stderr) => {
      const output = `${stdout || ''}\n${stderr || ''}`.trim();
      if (error && !output) {
        reject(new Error(`Не удалось запустить Java: ${error.message}`));
        return;
      }
      const match = /version\s+"(?:1\.)?(\d+)(?:[._](\d+))?/i.exec(output) || /(?:openjdk|java)\s+(\d+)(?:\.(\d+))?/i.exec(output);
      if (!match) {
        reject(new Error(`Не удалось определить версию Java:\n${output.slice(0, 1500)}`));
        return;
      }
      let major = Number(match[1]);
      if (major === 1) major = Number(match[2]) || 8;
      const versionMatch = /version\s+"([^"]+)"/i.exec(output);
      const vendorMatch = /(OpenJDK|Temurin|Oracle|Microsoft|Azul|Zulu|GraalVM|Eclipse Adoptium)/i.exec(output);
      resolve({
        path: javaPath,
        major,
        version: versionMatch ? versionMatch[1] : match[0],
        vendor: vendorMatch ? vendorMatch[1] : 'Java',
        raw: output,
      });
    });
  });
}

function findJavaIn(root, maxDepth = 5) {
  const queue = [{ dir: root, depth: 0 }];
  while (queue.length) {
    const { dir, depth } = queue.shift();
    if (depth > maxDepth) continue;
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isFile() && entry.name.toLowerCase() === JAVA_EXE) return full;
      if (entry.isDirectory() && entry.name !== 'node_modules') queue.push({ dir: full, depth: depth + 1 });
    }
  }
  return null;
}

class JavaManager {
  constructor({ paths, logger, http, onProgress }) {
    this.paths = paths;
    this.logger = logger;
    this.http = http;
    this.onProgress = onProgress;
    this.cache = new Map();
    this.detectCache = null;
    this.detectAt = 0;
  }

  async probe(javaPath, { cache = true } = {}) {
    const key = path.resolve(javaPath).toLowerCase();
    if (cache && this.cache.has(key)) return this.cache.get(key);
    const result = await probeJava(javaPath);
    this.cache.set(key, result);
    return result;
  }

  async detect({ includeCommon = true } = {}) {
    if (this.detectCache && Date.now() - this.detectAt < 30000) return this.detectCache.slice();
    const candidates = [];
    const add = (value) => {
      if (!value) return;
      const normalized = path.resolve(value);
      if (!candidates.some((candidate) => candidate.toLowerCase() === normalized.toLowerCase())) candidates.push(normalized);
    };

    if (process.env.JAVA_HOME) add(path.join(process.env.JAVA_HOME, 'bin', JAVA_EXE));
    for (const dir of String(process.env.PATH || '').split(path.delimiter)) {
      if (dir.trim()) add(path.join(dir.trim(), JAVA_EXE));
    }
    try {
      for (const entry of fs.readdirSync(this.paths.runtimesDir, { withFileTypes: true })) {
        if (entry.isDirectory()) {
          const exe = findJavaIn(path.join(this.paths.runtimesDir, entry.name), 3);
          if (exe) add(exe);
        }
      }
    } catch {}

    if (includeCommon) {
      const roots = [
        'C:\\Program Files\\Java',
        'C:\\Program Files\\Eclipse Adoptium',
        'C:\\Program Files\\Microsoft',
        'C:\\Program Files\\Amazon Corretto',
        'C:\\Program Files\\Zulu',
        path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Eclipse Adoptium'),
      ];
      for (const root of roots) {
        if (!root) continue;
        try {
          for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
            if (!entry.isDirectory()) continue;
            const exe = path.join(root, entry.name, 'bin', JAVA_EXE);
            if (fs.existsSync(exe)) add(exe);
          }
        } catch {}
      }
      const localJava = path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Microsoft', 'jdk');
      if (fs.existsSync(localJava)) {
        try {
          for (const entry of fs.readdirSync(localJava, { withFileTypes: true })) {
            if (entry.isDirectory()) {
              const exe = path.join(localJava, entry.name, 'bin', JAVA_EXE);
              if (fs.existsSync(exe)) add(exe);
            }
          }
        } catch {}
      }
    }

    const result = [];
    // Probe runtimes concurrently instead of spawning `java -version` one by
    // one; sequential probing is what made "Play" feel slow on machines with
    // several JDKs installed.
    const probed = await Promise.all(candidates.map(async (candidate) => {
      if (!fs.existsSync(candidate)) return null;
      try {
        return await this.probe(candidate);
      } catch (error) {
        this.logger.debug('java', `Skipping ${candidate}: ${error.message}`);
        return null;
      }
    }));
    for (const info of probed) if (info) result.push(info);
    result.sort((a, b) => a.major - b.major || a.path.localeCompare(b.path));
    this.detectCache = result;
    this.detectAt = Date.now();
    this.logger.info('java', `Detected ${result.length} Java runtime(s): ${result.map((item) => `${item.major} (${item.path})`).join(', ') || 'none'}`);
    return result;
  }

  async resolve({ requiredMajor, settings }) {
    if (settings.javaPath) {
      const info = await this.probe(settings.javaPath);
      if (info.major < requiredMajor) {
        throw new Error(`Выбранная Java ${info.major} не подходит для этой версии: требуется Java ${requiredMajor}+.`);
      }
      if (requiredMajor <= 8 && info.major !== 8) {
        throw new Error(`Для этой старой версии нужна именно Java 8, а выбрана Java ${info.major}.`);
      }
      this.logger.info('java', `Using manually selected Java ${info.major}: ${info.path}`);
      return { ...info, source: 'manual' };
    }

    const all = await this.detect();
    let candidates = all.filter((item) => item.major >= requiredMajor);
    if (requiredMajor <= 8) candidates = all.filter((item) => item.major === 8);
    candidates.sort((a, b) => {
      const exactA = a.major === requiredMajor ? 0 : 1;
      const exactB = b.major === requiredMajor ? 0 : 1;
      return exactA - exactB || a.major - b.major;
    });
    if (candidates.length > 0) {
      this.logger.info('java', `Using Java ${candidates[0].major} for required ${requiredMajor}: ${candidates[0].path}`);
      return { ...candidates[0], source: 'detected' };
    }

    if (settings.autoDownloadJava !== false) {
      this.logger.info('java', `No compatible Java ${requiredMajor} found; downloading Temurin JRE ${requiredMajor}`);
      try {
        return { ...(await this.downloadRuntime(requiredMajor)), source: 'downloaded' };
      } catch (error) {
        if (requiredMajor === 16) {
          this.logger.warn('java', `Java 16 is not offered by Adoptium (${error.message}); using Java 17 instead`);
          return { ...(await this.downloadRuntime(17)), source: 'downloaded' };
        }
        throw error;
      }
    }

    throw new Error(`Не найдена Java ${requiredMajor}+. Укажите путь к java.exe в настройках или включите автозагрузку Java.`);
  }

  runtimeTarget(major) {
    return path.join(this.paths.runtimesDir, `temurin-${major}`);
  }

  async downloadRuntime(major) {
    const target = this.runtimeTarget(major);
    const existing = path.join(target, 'bin', JAVA_EXE);
    if (fs.existsSync(existing)) {
      try { return await this.probe(existing, { cache: false }); } catch {}
    }
    if (fs.existsSync(target)) {
      try { fs.rmSync(target, { recursive: true, force: true }); } catch {}
    }
    // Leftovers from an interrupted extraction only get in the way.
    try {
      for (const entry of fs.readdirSync(this.paths.runtimesDir)) {
        if (/^\.extract-\d+-/.test(entry)) {
          try { fs.rmSync(path.join(this.paths.runtimesDir, entry), { recursive: true, force: true }); } catch {}
        }
      }
    } catch {}
    const api = `https://api.adoptium.net/v3/assets/latest/${major}/hotspot?architecture=x64&image_type=jre&os=windows&vendor=eclipse`;
    const assets = await this.http.withRetry(`Adoptium JRE ${major}`, () => this.http.fetchJson(api, { timeoutMs: 45000 }), { retries: 4 });
    const pkg = Array.isArray(assets) && assets[0]?.binary?.package;
    if (!pkg?.link) throw new Error(`Adoptium не предложил JRE для Java ${major}.`);
    const downloadsDir = path.join(this.paths.runtimesDir, 'downloads');
    ensureDir(downloadsDir);
    const zipFile = path.join(downloadsDir, pkg.name || `temurin-${major}.zip`);
    this.onProgress?.({
      stage: 'java',
      message: `Загрузка Java ${major} (${pkg.name || 'Temurin JRE'})`,
      percent: 0,
      bytesLabel: pkg.size ? formatBytes(pkg.size) : '',
    });
    let lastEmit = 0;
    await this.http.download(pkg.link, zipFile, {
      size: pkg.size,
      retries: 5,
      onChunk: (chunk, received, expected) => {
        const now = Date.now();
        if (now - lastEmit < 200) return;
        lastEmit = now;
        this.onProgress?.({
          stage: 'java',
          message: `Загрузка Java ${major}`,
          percent: expected ? Math.round((received / expected) * 1000) / 10 : 0,
          bytesLabel: `${formatBytes(received)} / ${formatBytes(expected || pkg.size || 0)}`,
        });
      },
    });

    const temp = path.join(this.paths.runtimesDir, `.extract-${major}-${Date.now()}`);
    ensureDir(temp);
    try {
      this.onProgress?.({ stage: 'java', message: `Распаковка Java ${major}`, percent: 95, bytesLabel: '' });
      await extractZipAsync(zipFile, temp);
      const javaExe = findJavaIn(temp, 4);
      if (!javaExe) throw new Error('В архиве Java не найден bin/java.exe.');
      let runtimeRoot = path.dirname(path.dirname(javaExe));
      await moveDirectory(runtimeRoot, target);
      const finalExe = path.join(target, 'bin', JAVA_EXE);
      const info = await this.probe(finalExe, { cache: false });
      this.detectCache = null;
      this.detectAt = 0;
      this.logger.info('java', `Installed Temurin JRE ${info.major} at ${target}`);
      this.onProgress?.({ stage: 'java', message: `Java ${major} готова`, percent: 100, bytesLabel: '' });
      return info;
    } finally {
      try { fs.rmSync(temp, { recursive: true, force: true }); } catch {}
      try { fs.rmSync(zipFile, { force: true }); } catch {}
    }
  }
}

module.exports = { JavaManager, probeJava, findJavaIn, moveDirectory };

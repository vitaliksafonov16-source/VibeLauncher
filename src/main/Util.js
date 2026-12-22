'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function readJson(file, fallback = undefined) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT' && fallback !== undefined) return fallback;
    throw error;
  }
}

function sleepSync(ms) {
  try {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  } catch {}
}

const TRANSIENT_FS_CODES = new Set(['UNKNOWN', 'EIO', 'EAGAIN', 'EBUSY']);

function isTransientFsError(error) {
  return TRANSIENT_FS_CODES.has(String(error?.code || '').toUpperCase());
}

function statSyncRetry(file, { retries = 4, baseDelayMs = 100 } = {}) {
  for (let attempt = 0; ; attempt++) {
    try {
      return fs.statSync(file);
    } catch (error) {
      if (error.code === 'ENOENT') throw error;
      const retryable = isTransientFsError(error) || ['EPERM', 'EBUSY', 'EACCES'].includes(error.code);
      if (!retryable || attempt >= retries) throw error;
      sleepSync(baseDelayMs * (attempt + 1));
    }
  }
}

// Windows + OneDrive/antivirus can hold a short-lived lock on the destination
// while it is being indexed, and cloud-backed files (OneDrive placeholders) can
// intermittently fail reads with UNKNOWN/EIO. Retry the rename and, if the lock
// persists, fall back to copying the bytes. Never delete `temp` on failure: for
// downloads it is the resumable `.part` file and must survive to the next try.
function replaceFileSync(temp, file) {
  const retryable = new Set([...TRANSIENT_FS_CODES, 'EPERM', 'EACCES', 'EEXIST']);
  let lastError = null;
  for (let attempt = 0; attempt < 8; attempt++) {
    try {
      fs.renameSync(temp, file);
      return;
    } catch (error) {
      lastError = error;
      if (!retryable.has(String(error.code || '').toUpperCase())) break;
      try {
        fs.copyFileSync(temp, file);
        fs.rmSync(temp, { force: true });
        return;
      } catch (copyError) {
        lastError = copyError;
      }
      sleepSync(60 * (attempt + 1));
    }
  }
  throw lastError;
}

function writeJsonAtomic(file, value) {
  ensureDir(path.dirname(file));
  const temp = `${file}.tmp-${process.pid}-${crypto.randomBytes(4).toString('hex')}`;
  fs.writeFileSync(temp, JSON.stringify(value, null, 2), 'utf8');
  replaceFileSync(temp, file);
}

function writeFileAtomic(file, data) {
  ensureDir(path.dirname(file));
  const temp = `${file}.tmp-${process.pid}-${crypto.randomBytes(4).toString('hex')}`;
  fs.writeFileSync(temp, data);
  replaceFileSync(temp, file);
}

async function sha1File(file, { retries = 4, baseDelayMs = 120 } = {}) {
  const attempt = (index) => new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha1');
    const stream = fs.createReadStream(file);
    let settled = false;
    const finish = (callback) => {
      if (settled) return;
      settled = true;
      callback();
    };
    stream.on('error', (error) => {
      try { stream.destroy(); } catch {}
      if (isTransientFsError(error) && index < retries) {
        if (settled) return;
        settled = true;
        setTimeout(() => { attempt(index + 1).then(resolve, reject); }, baseDelayMs * (index + 1));
        return;
      }
      finish(() => reject(error));
    });
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => finish(() => resolve(hash.digest('hex'))));
  });
  return attempt(0);
}

async function copyFileRetry(source, dest, { retries = 4, baseDelayMs = 120 } = {}) {
  for (let attempt = 0; ; attempt++) {
    try {
      await fs.promises.copyFile(source, dest);
      return;
    } catch (error) {
      if (!isTransientFsError(error) || attempt >= retries) throw error;
      await sleep(baseDelayMs * (attempt + 1));
    }
  }
}

function sha1Text(text) {
  return crypto.createHash('sha1').update(text).digest('hex');
}

function md5(text) {
  return crypto.createHash('md5').update(text).digest('hex');
}

function randomToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('base64url');
}

function offlineUuid(username) {
  const hash = md5(`OfflinePlayer:${username}`);
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-3${hash.slice(13, 16)}-${((parseInt(hash.slice(16, 18), 16) & 0x3f) | 0x80).toString(16)}${hash.slice(18, 20)}-${hash.slice(20, 32)}`;
}

function safeJoin(root, relative) {
  const normalizedRoot = path.resolve(root);
  const target = path.resolve(normalizedRoot, relative);
  if (target !== normalizedRoot && !target.startsWith(normalizedRoot + path.sep)) {
    throw new Error(`Unsafe path outside root: ${relative}`);
  }
  return target;
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const index = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${(bytes / 1024 ** index).toFixed(index === 0 ? 0 : 1)} ${units[index]}`;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function tailFile(file, maxBytes = 256 * 1024) {
  try {
    const stat = fs.statSync(file);
    const start = Math.max(0, stat.size - maxBytes);
    const fd = fs.openSync(file, 'r');
    try {
      const buffer = Buffer.alloc(stat.size - start);
      fs.readSync(fd, buffer, 0, buffer.length, start);
      return buffer.toString('utf8');
    } finally {
      fs.closeSync(fd);
    }
  } catch (error) {
    if (error.code === 'ENOENT') return '';
    throw error;
  }
}

module.exports = {
  ensureDir,
  readJson,
  writeJsonAtomic,
  writeFileAtomic,
  replaceFileSync,
  sha1File,
  copyFileRetry,
  isTransientFsError,
  statSyncRetry,
  sha1Text,
  md5,
  randomToken,
  offlineUuid,
  safeJoin,
  formatBytes,
  sleep,
  parseDate,
  tailFile,
};

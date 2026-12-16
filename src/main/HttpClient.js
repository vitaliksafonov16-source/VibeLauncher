'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { Readable, Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { ensureDir, sleep } = require('./Util');
const { USER_AGENT } = require('../shared/constants');

class HttpError extends Error {
  constructor(message, { status = 0, url = '', code = null } = {}) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.url = url;
    if (code) this.code = code;
  }
}

class HttpClient {
  constructor({ logger, userAgent = USER_AGENT } = {}) {
    this.logger = logger;
    this.userAgent = userAgent;
  }

  async fetch(url, { timeoutMs = 30000, signal, headers = {}, method = 'GET', body } = {}) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(new Error(`Timeout after ${timeoutMs} ms`)), timeoutMs);
    const onAbort = () => controller.abort(signal.reason);
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    try {
      const response = await fetch(url, {
        method,
        body,
        redirect: 'follow',
        signal: controller.signal,
        headers: {
          'User-Agent': this.userAgent,
          'Accept': '*/*',
          ...headers,
        },
      });
      return response;
    } finally {
      clearTimeout(timeout);
      if (signal) signal.removeEventListener('abort', onAbort);
    }
  }

  async fetchJson(url, options = {}) {
    const response = await this.fetch(url, options);
    if (!response.ok) {
      throw new HttpError(`HTTP ${response.status} for ${url}`, { status: response.status, url });
    }
    const text = await response.text();
    try {
      return JSON.parse(text);
    } catch (error) {
      throw new HttpError(`Invalid JSON from ${url}: ${error.message}`, { status: response.status, url });
    }
  }

  async fetchText(url, options = {}) {
    const response = await this.fetch(url, options);
    if (!response.ok) {
      throw new HttpError(`HTTP ${response.status} for ${url}`, { status: response.status, url });
    }
    return response.text();
  }

  async withRetry(label, fn, { retries = 3, baseDelayMs = 700, signal } = {}) {
    let lastError;
    for (let attempt = 0; attempt <= retries; attempt++) {
      if (signal?.aborted) throw signal.reason || new Error('Aborted');
      try {
        return await fn(attempt);
      } catch (error) {
        lastError = error;
        const status = error.status || 0;
        const retryable = status === 0 || status === 408 || status === 429 || status >= 500;
        if (!retryable || attempt === retries) break;
        const delay = Math.min(8000, baseDelayMs * 2 ** attempt) + Math.floor(Math.random() * 250);
        this.logger?.warn('http', `${label}: ${error.message}; retry ${attempt + 1}/${retries} in ${delay} ms`);
        await sleep(delay);
      }
    }
    throw lastError;
  }

  async download(url, dest, { sha1, size, signal, retries = 3, onChunk } = {}) {
    ensureDir(path.dirname(dest));
    if (fs.existsSync(dest)) {
      try {
        const stat = fs.statSync(dest);
        let valid = stat.isFile();
        if (valid && Number(size)) valid = stat.size === Number(size);
        if (valid && sha1) {
          const actual = await new Promise((resolve, reject) => {
            const hash = crypto.createHash('sha1');
            const stream = fs.createReadStream(dest);
            stream.on('error', reject);
            stream.on('data', (chunk) => hash.update(chunk));
            stream.on('end', () => resolve(hash.digest('hex')));
          });
          valid = actual.toLowerCase() === String(sha1).toLowerCase();
        }
        if (valid) return { sha1: sha1 || null, size: stat.size, cached: true };
        fs.rmSync(dest, { force: true });
      } catch (error) {
        if (error.code === 'EPERM' || error.code === 'EBUSY' || error.code === 'EACCES') {
          throw new HttpError(`Файл ${path.basename(dest)} занят. Закрой Minecraft и повтори установку.`, { status: 0, url, code: 'FILE_LOCKED' });
        }
        throw error;
      }
    }
    await this.withRetry(`download ${path.basename(dest)}`, async () => {
      const response = await this.fetch(url, { timeoutMs: 60000, signal, headers: { Accept: 'application/octet-stream' } });
      if (!response.ok) {
        throw new HttpError(`HTTP ${response.status} for ${url}`, { status: response.status, url });
      }
      if (!response.body) throw new HttpError(`Empty response body for ${url}`, { url });
      const expected = Number(size) || Number(response.headers.get('content-length')) || 0;
      const hash = crypto.createHash('sha1');
      let received = 0;
      const temp = `${dest}.part-${process.pid}-${crypto.randomBytes(4).toString('hex')}`;
      const meter = new Transform({
        transform(chunk, _encoding, callback) {
          received += chunk.length;
          hash.update(chunk);
          if (onChunk) onChunk(chunk.length, received, expected);
          callback(null, chunk);
        },
      });
      try {
        await pipeline(Readable.fromWeb(response.body), meter, fs.createWriteStream(temp));
        if (expected > 0 && received !== expected) {
          throw new HttpError(`Size mismatch for ${url}: expected ${expected}, got ${received}`, { url });
        }
        const actualSha1 = hash.digest('hex');
        if (sha1 && actualSha1.toLowerCase() !== String(sha1).toLowerCase()) {
          throw new HttpError(`SHA-1 mismatch for ${url}: expected ${sha1}, got ${actualSha1}`, { url });
        }
        fs.renameSync(temp, dest);
        return { sha1: actualSha1, size: received };
      } catch (error) {
        try { fs.rmSync(temp, { force: true }); } catch {}
        throw error;
      }
    }, { retries, signal });
  }
}

module.exports = { HttpClient, HttpError };

'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { Readable, Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { ensureDir, replaceFileSync, sleep, sha1File, isTransientFsError, statSyncRetry } = require('./Util');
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

function abortReason(signal, fallback = 'Aborted') {
  if (signal?.reason instanceof Error) return signal.reason;
  if (typeof signal?.reason === 'string' && signal.reason) return new Error(signal.reason);
  return new Error(fallback);
}

function parseContentRange(value) {
  const match = String(value || '').trim().match(/^bytes\s+(\d+)-(\d+)\/(\d+|\*)$/i);
  if (!match) return null;
  const start = Number(match[1]);
  const end = Number(match[2]);
  const total = match[3] === '*' ? 0 : Number(match[3]);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return null;
  return { start, end, total };
}

async function discardBody(response) {
  try { await response?.body?.cancel?.(); } catch {}
}

async function sha1FileStreaming(file) {
  return sha1File(file, { retries: 5, baseDelayMs: 150 });
}

class HttpClient {
  constructor({ logger, userAgent = USER_AGENT } = {}) {
    this.logger = logger;
    this.userAgent = userAgent;
  }

  async fetch(url, { timeoutMs = 30000, signal, headers = {}, method = 'GET', body } = {}) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(new Error(`Timeout after ${timeoutMs} ms`)), timeoutMs);
    const onAbort = () => controller.abort(abortReason(signal));
    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      clearTimeout(timeout);
      if (signal) signal.removeEventListener('abort', onAbort);
    };
    if (signal) {
      if (signal.aborted) controller.abort(abortReason(signal));
      else signal.addEventListener('abort', onAbort, { once: true });
    }
    let response;
    try {
      response = await fetch(url, {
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
    } catch (error) {
      cleanup();
      throw error;
    }
    // The header timeout ends once headers arrive, but the caller's abort
    // signal must keep working while the response body is being streamed.
    clearTimeout(timeout);
    if (signal && response.body?.closed) {
      response.body.closed.then(cleanup, cleanup);
    } else if (!response.body || !signal) {
      cleanup();
    }
    return response;
  }

  async fetchJson(url, options = {}) {
    const response = await this.fetch(url, options);
    if (!response.ok) {
      await discardBody(response);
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
      await discardBody(response);
      throw new HttpError(`HTTP ${response.status} for ${url}`, { status: response.status, url });
    }
    return response.text();
  }

  async withRetry(label, fn, { retries = 4, baseDelayMs = 800, maxDelayMs = 12000, signal } = {}) {
    let lastError;
    for (let attempt = 0; attempt <= retries; attempt++) {
      if (signal?.aborted) throw abortReason(signal);
      try {
        return await fn(attempt);
      } catch (error) {
        lastError = error;
        const status = Number(error?.status) || 0;
        const retryable = status === 0 || status === 408 || status === 429 || status >= 500;
        if (!retryable || attempt === retries) break;
        const delay = Math.min(maxDelayMs, baseDelayMs * 2 ** attempt) + Math.floor(Math.random() * 300);
        this.logger?.warn('http', `${label}: ${error.message}; retry ${attempt + 1}/${retries} in ${delay} ms`);
        await sleep(delay);
        if (signal?.aborted) throw abortReason(signal);
      }
    }
    throw lastError;
  }

  async validateExisting(dest, { sha1, size, url } = {}) {
    let stat;
    try {
      stat = statSyncRetry(dest, { retries: 4, baseDelayMs: 140 });
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      if (['EPERM', 'EBUSY', 'EACCES'].includes(error.code)) {
        throw new HttpError(`Файл ${path.basename(dest)} занят. Закрой Minecraft и повтори установку.`, { status: 0, url, code: 'FILE_LOCKED' });
      }
      if (isTransientFsError(error)) {
        this.logger?.warn('http', `Could not stat existing ${path.basename(dest)}: ${error.message}; re-downloading`);
        return null;
      }
      throw error;
    }
    if (!stat.isFile()) return null;
    if (Number(size) && stat.size !== Number(size)) {
      try { fs.rmSync(dest, { force: true }); } catch {}
      return null;
    }
    if (sha1) {
      let actual;
      try {
        actual = await sha1File(dest, { retries: 4, baseDelayMs: 150 });
      } catch (error) {
        if (['EPERM', 'EBUSY', 'EACCES'].includes(error.code)) {
          throw new HttpError(`Файл ${path.basename(dest)} занят. Закрой Minecraft и повтори установку.`, { status: 0, url, code: 'FILE_LOCKED' });
        }
        // OneDrive placeholders and antivirus scanners can make an existing
        // file temporarily unreadable. Treat it as damaged and re-download
        // instead of aborting the whole installation.
        if (isTransientFsError(error) || error.code === 'ENOENT') {
          this.logger?.warn('http', `Could not verify existing ${path.basename(dest)}: ${error.message}; re-downloading`);
          return null;
        }
        throw error;
      }
      if (actual.toLowerCase() !== String(sha1).toLowerCase()) {
        try { fs.rmSync(dest, { force: true }); } catch {}
        return null;
      }
    }
    return { sha1: sha1 || null, size: stat.size, cached: true };
  }

  async download(url, dest, {
    sha1,
    size,
    signal,
    retries = 5,
    onChunk,
    headers = {},
    timeoutMs = 60000,
    idleTimeoutMs = 45000,
    baseDelayMs = 900,
    maxDelayMs = 12000,
  } = {}) {
    ensureDir(path.dirname(dest));

    // Keep the partial file at a stable path so an interrupted download can
    // be resumed with HTTP Range on the next attempt or after restarting the
    // launcher. If the destination already ends with ".part" (the VivoAsst
    // model uses that naming), write it directly instead of nesting ".part".
    const partial = dest.endsWith('.part') ? dest : `${dest}.part`;
    const directPartial = partial === dest;
    if (!directPartial) {
      const existing = await this.validateExisting(dest, { sha1, size, url });
      if (existing) return existing;
    }
    const knownSize = Number(size) || 0;
    let lastError = null;

    for (let attempt = 0; attempt <= retries; attempt++) {
      if (signal?.aborted) throw abortReason(signal);
      const attemptController = new AbortController();
      const onExternalAbort = () => attemptController.abort(abortReason(signal));
      if (signal) {
        if (signal.aborted) onExternalAbort();
        else signal.addEventListener('abort', onExternalAbort, { once: true });
      }
      let stallTimer = null;
      let stalled = false;
      try {
        let offset = 0;
        try {
          const stat = fs.statSync(partial);
          if (stat.isFile()) offset = stat.size;
        } catch {}
        if (knownSize && offset > knownSize) {
          try { fs.rmSync(partial, { force: true }); } catch {}
          offset = 0;
        }
        if (knownSize && offset === knownSize && offset > 0) {
          let valid = true;
          if (sha1) {
            let actual;
            try {
              actual = await sha1FileStreaming(partial);
            } catch (error) {
              // Keep the complete .part for the next retry instead of
              // throwing away potentially valid bytes on a transient read.
              throw new HttpError(`Could not verify partial download ${path.basename(partial)}: ${error.message}`, { url, code: error.code || 'PART_READ' });
            }
            valid = actual.toLowerCase() === String(sha1).toLowerCase();
          }
          if (valid) {
            if (!directPartial) {
              try { fs.rmSync(dest, { force: true }); } catch {}
              replaceFileSync(partial, dest);
            }
            return { sha1: sha1 || null, size: offset, cached: false, resumed: true };
          }
          try { fs.rmSync(partial, { force: true }); } catch {}
          offset = 0;
        }

        const requestHeaders = { Accept: 'application/octet-stream', ...headers };
        if (offset > 0) requestHeaders.Range = `bytes=${offset}-`;
        const response = await this.fetch(url, {
          timeoutMs,
          signal: attemptController.signal,
          headers: requestHeaders,
        });

        if (response.status === 416 && offset > 0) {
          await discardBody(response);
          try { fs.rmSync(partial, { force: true }); } catch {}
          throw new HttpError(`Range not satisfiable for ${url}`, { status: 416, url, code: 'RANGE' });
        }
        if (!response.ok) {
          await discardBody(response);
          throw new HttpError(`HTTP ${response.status} for ${url}`, { status: response.status, url });
        }
        if (!response.body) throw new HttpError(`Empty response body for ${url}`, { url });

        let expected = knownSize;
        let append = false;
        if (response.status === 206) {
          const range = parseContentRange(response.headers.get('content-range'));
          if (offset > 0) {
            if (!range || range.start !== offset) {
              await discardBody(response);
              try { fs.rmSync(partial, { force: true }); } catch {}
              throw new HttpError(`Invalid Content-Range for ${url}: expected start ${offset}`, { status: 206, url, code: 'RANGE' });
            }
            if (range.total && expected && range.total !== expected) {
              await discardBody(response);
              try { fs.rmSync(partial, { force: true }); } catch {}
              throw new HttpError(`Size changed for ${url}: expected ${expected}, server has ${range.total}`, { status: 206, url, code: 'RANGE' });
            }
            if (range.total && !expected) expected = range.total;
            append = true;
          } else {
            if (range && range.start !== 0) {
              await discardBody(response);
              throw new HttpError(`Unexpected Content-Range for ${url}`, { status: 206, url, code: 'RANGE' });
            }
            if (range?.total && !expected) expected = range.total;
          }
        } else {
          // A 200 response ignores our Range header and starts from zero.
          offset = 0;
          append = false;
          if (!expected) {
            const length = Number(response.headers.get('content-length'));
            if (Number.isFinite(length) && length > 0) expected = length;
          }
        }

        let received = offset;
        let lastActivity = Date.now();
        const checkEvery = Math.max(50, Math.min(1000, Math.floor(idleTimeoutMs / 4)));
        stallTimer = setInterval(() => {
          if (Date.now() - lastActivity < idleTimeoutMs) return;
          stalled = true;
          attemptController.abort(new HttpError(`Download stalled for ${url}`, { url, code: 'STALLED' }));
        }, checkEvery);
        stallTimer.unref?.();

        const meter = new Transform({
          transform(chunk, _encoding, callback) {
            lastActivity = Date.now();
            received += chunk.length;
            if (onChunk) {
              try { onChunk(chunk.length, received, expected); } catch {}
            }
            callback(null, chunk);
          },
        });
        try {
          await pipeline(
            Readable.fromWeb(response.body),
            meter,
            fs.createWriteStream(partial, { flags: append ? 'a' : 'w' }),
          );
        } catch (error) {
          if (stalled) {
            throw new HttpError(`Download stalled for ${url}`, { url, code: 'STALLED' });
          }
          if (signal?.aborted) throw abortReason(signal);
          throw error;
        } finally {
          clearInterval(stallTimer);
          stallTimer = null;
        }

        if (expected > 0 && received !== expected) {
          throw new HttpError(`Size mismatch for ${url}: expected ${expected}, got ${received}`, { url, code: 'SIZE_MISMATCH' });
        }
        let actualSha1 = null;
        if (sha1) {
          actualSha1 = await sha1FileStreaming(partial);
          if (actualSha1.toLowerCase() !== String(sha1).toLowerCase()) {
            try { fs.rmSync(partial, { force: true }); } catch {}
            throw new HttpError(`SHA-1 mismatch for ${url}: expected ${sha1}, got ${actualSha1}`, { url, code: 'HASH_MISMATCH' });
          }
        }
        if (!directPartial) {
          try { fs.rmSync(dest, { force: true }); } catch {}
          replaceFileSync(partial, dest);
        }
        return { sha1: actualSha1, size: received, resumed: Boolean(append) };
      } catch (error) {
        lastError = error;
        if (signal?.aborted) throw abortReason(signal, error?.message);
        const status = Number(error?.status) || 0;
        const nonRetryable = status > 0 && status < 500
          && status !== 408 && status !== 416 && status !== 429;
        if (error?.code === 'FILE_LOCKED' || nonRetryable) {
          if (nonRetryable) {
            try { fs.rmSync(partial, { force: true }); } catch {}
          }
          break;
        }
        if (attempt >= retries) break;
        const delay = Math.min(maxDelayMs, baseDelayMs * 2 ** attempt) + Math.floor(Math.random() * 300);
        this.logger?.warn('http', `download ${path.basename(dest)}: ${error.message}; retry ${attempt + 1}/${retries} in ${delay} ms`);
        await sleep(delay);
      } finally {
        if (stallTimer) clearInterval(stallTimer);
        if (signal) signal.removeEventListener('abort', onExternalAbort);
      }
    }
    if (lastError && ['EPERM', 'EBUSY', 'EACCES'].includes(lastError.code)) {
      throw new HttpError(`Файл ${path.basename(dest)} занят. Закрой Minecraft и повтори установку.`, { status: 0, url, code: 'FILE_LOCKED' });
    }
    throw lastError;
  }
}

module.exports = { HttpClient, HttpError };

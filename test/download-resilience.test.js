'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { HttpClient } = require('../src/main/HttpClient');
const { DownloadManager } = require('../src/main/DownloadManager');

function sha1(buffer) {
  return crypto.createHash('sha1').update(buffer).digest('hex');
}

async function createServer(handler) {
  const sockets = new Set();
  const server = http.createServer(handler);
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return {
    url: `http://127.0.0.1:${port}`,
    close: async () => {
      for (const socket of sockets) socket.destroy();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'vibe-download-'));
}

function parseRange(value, total) {
  const match = String(value || '').match(/^bytes=(\d+)-$/);
  if (!match) return null;
  const start = Number(match[1]);
  if (start < 0 || start >= total) return null;
  return start;
}

test('HttpClient resumes an interrupted download with HTTP Range and verifies SHA-1', async () => {
  const payload = crypto.randomBytes(180000);
  const requests = [];
  const server = await createServer((req, res) => {
    requests.push(req.headers.range || '');
    const start = parseRange(req.headers.range, payload.length);
    if (start !== null) {
      res.writeHead(206, {
        'Content-Length': payload.length - start,
        'Content-Range': `bytes ${start}-${payload.length - 1}/${payload.length}`,
      });
      res.end(payload.subarray(start));
      return;
    }
    res.writeHead(200, { 'Content-Length': payload.length });
    res.write(payload.subarray(0, 70000), () => {
      setTimeout(() => res.destroy(), 80);
    });
  });
  const dir = tempDir();
  try {
    const dest = path.join(dir, 'client.jar');
    const client = new HttpClient({ logger: { warn() {} } });
    const result = await client.download(`${server.url}/client.jar`, dest, {
      size: payload.length,
      sha1: sha1(payload),
      retries: 3,
      baseDelayMs: 10,
      idleTimeoutMs: 2000,
    });
    assert.equal(result.size, payload.length);
    assert.ok(requests.length >= 2, 'download must retry after the dropped connection');
    assert.match(requests[1], /^bytes=\d+-$/, 'retry must ask for the remaining bytes');
    assert.deepEqual(fs.readFileSync(dest), payload);
    assert.equal(fs.existsSync(`${dest}.part`), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    await server.close();
  }
});

test('HttpClient aborts a stalled body, resumes it and completes the file', async () => {
  const payload = crypto.randomBytes(120000);
  let stalls = 0;
  let rangeSeen = '';
  const server = await createServer((req, res) => {
    const start = parseRange(req.headers.range, payload.length);
    if (start !== null) {
      rangeSeen = req.headers.range;
      res.writeHead(206, {
        'Content-Length': payload.length - start,
        'Content-Range': `bytes ${start}-${payload.length - 1}/${payload.length}`,
      });
      res.end(payload.subarray(start));
      return;
    }
    if (stalls === 0) {
      stalls += 1;
      res.writeHead(200, { 'Content-Length': payload.length });
      res.write(payload.subarray(0, 20000));
      // Leave the response open without sending the rest: the client must
      // detect the stall, abort, and resume from the bytes already on disk.
      return;
    }
    res.writeHead(200, { 'Content-Length': payload.length });
    res.end(payload);
  });
  const dir = tempDir();
  try {
    const dest = path.join(dir, 'stalled.bin');
    const client = new HttpClient({ logger: { warn() {} } });
    const chunks = [];
    await client.download(`${server.url}/stalled.bin`, dest, {
      size: payload.length,
      sha1: sha1(payload),
      retries: 2,
      baseDelayMs: 10,
      idleTimeoutMs: 150,
      onChunk: (_chunk, received, expected) => chunks.push([received, expected]),
    });
    assert.equal(stalls, 1);
    assert.match(rangeSeen, /^bytes=\d+-$/);
    assert.deepEqual(fs.readFileSync(dest), payload);
    assert.ok(chunks.length > 0);
    assert.equal(chunks.at(-1)[0], payload.length);
    assert.equal(chunks.at(-1)[1], payload.length);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    await server.close();
  }
});

test('HttpClient resumes a partial file left by a previous launcher session', async () => {
  const payload = crypto.randomBytes(90000);
  const requests = [];
  const server = await createServer((req, res) => {
    requests.push(req.headers.range || '');
    const start = parseRange(req.headers.range, payload.length);
    if (start === null) {
      res.writeHead(200, { 'Content-Length': payload.length });
      res.end(payload);
      return;
    }
    res.writeHead(206, {
      'Content-Length': payload.length - start,
      'Content-Range': `bytes ${start}-${payload.length - 1}/${payload.length}`,
    });
    res.end(payload.subarray(start));
  });
  const dir = tempDir();
  try {
    const dest = path.join(dir, 'asset.bin');
    fs.writeFileSync(`${dest}.part`, payload.subarray(0, 40000));
    const client = new HttpClient({ logger: { warn() {} } });
    const result = await client.download(`${server.url}/asset.bin`, dest, {
      size: payload.length,
      sha1: sha1(payload),
      retries: 1,
      baseDelayMs: 10,
    });
    assert.deepEqual(fs.readFileSync(dest), payload);
    assert.equal(result.resumed, true);
    assert.deepEqual(requests, [`bytes=40000-`]);
    assert.equal(fs.existsSync(`${dest}.part`), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    await server.close();
  }
});

test('HttpClient resumes a partial file when the destination itself ends in .part', async () => {
  const payload = crypto.randomBytes(75000);
  const requests = [];
  const server = await createServer((req, res) => {
    requests.push(req.headers.range || '');
    const start = parseRange(req.headers.range, payload.length);
    if (start === null) {
      res.writeHead(200, { 'Content-Length': payload.length });
      res.end(payload);
      return;
    }
    res.writeHead(206, {
      'Content-Length': payload.length - start,
      'Content-Range': `bytes ${start}-${payload.length - 1}/${payload.length}`,
    });
    res.end(payload.subarray(start));
  });
  const dir = tempDir();
  try {
    const part = path.join(dir, 'model.gguf.part');
    fs.writeFileSync(part, payload.subarray(0, 30000));
    const client = new HttpClient({ logger: { warn() {} } });
    const result = await client.download(`${server.url}/model.gguf`, part, {
      size: payload.length,
      retries: 1,
      baseDelayMs: 10,
    });
    assert.deepEqual(fs.readFileSync(part), payload);
    assert.equal(result.resumed, true);
    assert.deepEqual(requests, ['bytes=30000-']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    await server.close();
  }
});

test('HttpClient does not retry a 404 and drops the partial file', async () => {
  let requests = 0;
  const server = await createServer((_req, res) => {
    requests += 1;
    res.writeHead(404);
    res.end('missing');
  });
  const dir = tempDir();
  try {
    const dest = path.join(dir, 'missing.jar');
    const client = new HttpClient({ logger: { warn() {} } });
    await assert.rejects(
      () => client.download(`${server.url}/missing.jar`, dest, { retries: 3, baseDelayMs: 5 }),
      /HTTP 404/,
    );
    assert.equal(requests, 1);
    assert.equal(fs.existsSync(dest), false);
    assert.equal(fs.existsSync(`${dest}.part`), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    await server.close();
  }
});

test('HttpClient retries a fresh download after a SHA-1 mismatch', async () => {
  const payload = Buffer.alloc(4096, 7);
  let requests = 0;
  const server = await createServer((_req, res) => {
    requests += 1;
    res.writeHead(200, { 'Content-Length': payload.length });
    res.end(payload);
  });
  const dir = tempDir();
  try {
    const dest = path.join(dir, 'corrupt.bin');
    const client = new HttpClient({ logger: { warn() {} } });
    await assert.rejects(
      () => client.download(`${server.url}/corrupt.bin`, dest, {
        size: payload.length,
        sha1: '0'.repeat(40),
        retries: 2,
        baseDelayMs: 5,
      }),
      /SHA-1 mismatch/,
    );
    assert.equal(requests, 3);
    assert.equal(fs.existsSync(dest), false);
    assert.equal(fs.existsSync(`${dest}.part`), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    await server.close();
  }
});

test('DownloadManager keeps going after one failed file and reports all failures', async () => {
  const files = new Map([
    ['/fail.jar', null],
    ['/one.jar', Buffer.from('one')],
    ['/two.jar', Buffer.from('two')],
    ['/three.jar', Buffer.from('three')],
  ]);
  const server = await createServer((req, res) => {
    const body = files.get(req.url);
    if (!body) {
      res.writeHead(404);
      res.end('not found');
      return;
    }
    res.writeHead(200, { 'Content-Length': body.length });
    res.end(body);
  });
  const dir = tempDir();
  try {
    const client = new HttpClient({ logger: { warn() {} } });
    const manager = new DownloadManager({ logger: { error() {} }, http: client });
    const tasks = [...files.keys()].map((name) => ({
      url: `${server.url}${name}`,
      dest: path.join(dir, name.slice(1)),
      size: files.get(name)?.length || 0,
      label: name.slice(1),
      retries: 0,
    }));
    const progress = [];
    await assert.rejects(
      () => manager.run(tasks, { concurrency: 2, onProgress: (event) => progress.push(event) }),
      (error) => {
        assert.match(error.message, /Не удалось скачать файл fail\.jar/);
        assert.equal(error.failures.length, 1);
        return true;
      },
    );
    for (const [name, body] of files) {
      const dest = path.join(dir, name.slice(1));
      if (body) assert.deepEqual(fs.readFileSync(dest), body, `${name} must still be downloaded`);
      else assert.equal(fs.existsSync(dest), false);
    }
    assert.ok(progress.some((event) => /Ошибка: fail\.jar/.test(event.message)));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    await server.close();
  }
});

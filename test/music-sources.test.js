'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { registerIpc } = require('../src/main/Ipc');

const root = path.join(__dirname, '..');

function read(file) {
  return fs.readFileSync(path.join(root, file), 'utf8');
}

function ipcFixture(overrides = {}) {
  const handlers = new Map();
  const mainFrame = {};
  const sent = [];
  const webContents = {
    mainFrame,
    isDestroyed: () => false,
    send: (channel, data) => sent.push({ channel, data }),
  };
  const window = { webContents };
  const opened = [];
  const smtcCalls = [];
  const music = {
    musicDir: 'C:\\music',
    list: () => [],
    smtc: async (...args) => {
      smtcCalls.push(args);
      return { active: false, sessions: [] };
    },
  };
  const vivo = {
    status: () => ({ ready: false, runtimeAvailable: true, model: { installed: false, size: 16, received: 0 } }),
    downloadModel: async (onProgress) => {
      onProgress?.({ type: 'model-download', stage: 'download', received: 8, total: 16, percent: 50 });
      onProgress?.({ type: 'model-download', stage: 'done', received: 16, total: 16, percent: 100 });
      return { ready: true, model: { installed: true, size: 16, received: 16 } };
    },
    build: async (payload, onProgress) => {
      onProgress?.({ type: 'build', stage: 'mods', percent: 50, message: 'installing', buildId: 'vivo-pack' });
      onProgress?.({ type: 'build', stage: 'done', percent: 100, message: 'ready', buildId: 'vivo-pack' });
      return { separate: true, buildId: 'vivo-pack', id: 'vivo-pack', name: 'Vivo Pack', mods: [], skipped: [], payload };
    },
    chat: async (payload, onProgress) => {
      onProgress?.({ type: 'chat', stage: 'thinking', message: 'Виво думает…', percent: 35 });
      onProgress?.({ type: 'chat', stage: 'done', message: 'Ответ готов', percent: 100 });
      return { reply: `Ответ на: ${payload.message}`, logsIncluded: true };
    },
  };
  const services = {
    paths: { logsDir: 'C:\\logs', dataRoot: 'C:\\data' },
    logger: { info() {}, warn() {}, error() {} },
    accounts: { getActiveUser: () => null, logout: async () => ({ ok: true }), listUsers: () => [] },
    elyby: { getActiveUser: () => null, logout: async () => ({ ok: true }) },
    microsoft: { getActiveUser: () => null, logout: async () => ({ ok: true }) },
    authProviders: { list: () => [] },
    music,
    vivo,
    ...overrides,
  };
  const ipcMain = {
    handle: (channel, handler) => handlers.set(channel, handler),
    removeHandler: (channel) => handlers.delete(channel),
    on() {},
    removeListener() {},
  };
  const cleanup = registerIpc({
    getWindow: () => window,
    services,
    ipcMain,
    shell: {
      openExternal: async (url) => { opened.push(url); },
      openPath: async () => '',
    },
  });
  const call = (channel, payload, event = { sender: webContents, senderFrame: mainFrame }) => handlers.get(channel)(event, payload);
  return { handlers, sent, opened, smtcCalls, webContents, mainFrame, call, cleanup };
}

test('music IPC opens Spotify, Yandex and other supported music sources', async () => {
  const f = ipcFixture();
  try {
    const expected = {
      yandex: 'https://music.yandex.ru/',
      spotify: 'https://open.spotify.com/',
      youtube: 'https://music.youtube.com/',
      soundcloud: 'https://soundcloud.com/',
      vk: 'https://vk.com/music',
      deezer: 'https://www.deezer.com/',
    };
    for (const [source, url] of Object.entries(expected)) {
      const result = await f.call('music:open-source', { source });
      assert.equal(result.ok, true);
      assert.deepEqual(result.data, { source, url });
    }
    const normalized = await f.call('music:open-source', { source: '  SPOTIFY ' });
    assert.equal(normalized.ok, true);
    assert.deepEqual(normalized.data, { source: 'spotify', url: 'https://open.spotify.com/' });
    const unknown = await f.call('music:open-source', { source: 'napster' });
    assert.equal(unknown.ok, false);
    assert.match(unknown.error.message, /Неизвестный музыкальный сервис/);
    assert.equal(f.opened.length, Object.keys(expected).length + 1);

    const legacy = await f.call('music:open-yandex');
    assert.equal(legacy.ok, true);
    assert.deepEqual(f.opened.at(-1), 'https://music.yandex.ru/');

    const blocked = await f.call('music:open-source', { source: 'spotify' }, { sender: {}, senderFrame: {} });
    assert.equal(blocked.ok, false);
    assert.equal(blocked.error.code, 'FORBIDDEN');
  } finally {
    f.cleanup();
  }
});

test('music:smtc forwards generic source, group and position to the system media bridge', async () => {
  const f = ipcFixture();
  try {
    const status = await f.call('music:smtc', { action: 'status', source: 'Spotify.exe', group: 'spotify', position: 42 });
    assert.equal(status.ok, true);
    assert.deepEqual(f.smtcCalls[0], ['status', 42, 'Spotify.exe', 'spotify']);
    await f.call('music:smtc', { action: 'seek', position: 12.5 });
    assert.deepEqual(f.smtcCalls[1], ['seek', 12.5, '', '']);
    await f.call('music:smtc', null);
    assert.deepEqual(f.smtcCalls[2], ['status', -1, '', '']);
    await f.call('music:smtc', { action: 'status', position: '8.25', source: 'MSEdge', group: 'yandex' });
    assert.deepEqual(f.smtcCalls[3], ['status', 8.25, 'MSEdge', 'yandex']);
  } finally {
    f.cleanup();
  }
});

test('VivoAsst IPC exposes status, model download and build progress to the renderer', async () => {
  const f = ipcFixture();
  try {
    const status = await f.call('vivo:status');
    assert.equal(status.ok, true);
    assert.equal(status.data.ready, false);
    assert.equal(status.data.model.installed, false);

    const downloaded = await f.call('vivo:download');
    assert.equal(downloaded.ok, true);
    assert.equal(downloaded.data.ready, true);
    assert.deepEqual(f.sent.filter((item) => item.channel === 'vivo:progress').map((item) => item.data.stage), ['download', 'done']);

    f.sent.length = 0;
    const payload = { mode: 'list', input: 'Sodium', versionId: '1.21.5', loader: 'fabric' };
    const built = await f.call('vivo:build', payload);
    assert.equal(built.ok, true);
    assert.equal(built.data.buildId, 'vivo-pack');
    assert.deepEqual(built.data.payload, payload);
    assert.deepEqual(f.sent, [
      { channel: 'vivo:progress', data: { type: 'build', stage: 'mods', percent: 50, message: 'installing', buildId: 'vivo-pack' } },
      { channel: 'vivo:progress', data: { type: 'build', stage: 'done', percent: 100, message: 'ready', buildId: 'vivo-pack' } },
    ]);
    assert.equal(f.sent.every((item) => item.channel === 'vivo:progress'), true);

    f.sent.length = 0;
    const chat = await f.call('vivo:chat', { message: 'Привет, Виво', history: [{ role: 'user', content: 'Привет' }], includeLogs: false });
    assert.equal(chat.ok, true);
    assert.equal(chat.data.reply, 'Ответ на: Привет, Виво');
    assert.deepEqual(f.sent.map((item) => item.data.stage), ['thinking', 'done']);
    assert.equal(f.sent.every((item) => item.channel === 'vivo:progress' && item.data.type === 'chat'), true);

    const blocked = await f.call('vivo:build', payload, { sender: {}, senderFrame: {} });
    assert.equal(blocked.ok, false);
    assert.equal(blocked.error.code, 'FORBIDDEN');

    f.cleanup();
    assert.equal(f.handlers.has('vivo:status'), false);
    assert.equal(f.handlers.has('vivo:download'), false);
    assert.equal(f.handlers.has('vivo:build'), false);
    assert.equal(f.handlers.has('vivo:chat'), false);
    assert.equal(f.handlers.has('music:open-source'), false);
    assert.equal(f.handlers.has('music:smtc'), false);
  } finally {
    f.cleanup();
  }
});

test('VivoAsst IPC surfaces manager errors as structured failures', async () => {
  const f = ipcFixture({
    vivo: {
      status: () => ({ ready: false }),
      downloadModel: async () => { throw new Error('Сеть недоступна'); },
      build: async () => { throw new Error('Модель VivoAsst не установлена'); },
      chat: async () => { throw new Error('Модель VivoAsst не установлена'); },
    },
  });
  try {
    const download = await f.call('vivo:download');
    assert.equal(download.ok, false);
    assert.equal(download.error.message, 'Сеть недоступна');
    const build = await f.call('vivo:build', { mode: 'description', input: 'test', versionId: '1.21.5' });
    assert.equal(build.ok, false);
    assert.equal(build.error.message, 'Модель VivoAsst не установлена');
    const chat = await f.call('vivo:chat', { message: 'test' });
    assert.equal(chat.ok, false);
    assert.equal(chat.error.message, 'Модель VivoAsst не установлена');
  } finally {
    f.cleanup();
  }
});

test('renderer wiring exposes VivoAsst and generalized music sources while keeping CSP strict', () => {
  const html = read('ui/index.html');
  for (const id of [
    'vivoStatusBadge', 'vivoModelName', 'vivoModelMeta', 'vivoRuntimeMeta', 'vivoStatusText',
    'vivoProgressBar', 'vivoDownload', 'vivoRefresh', 'vivoTarget', 'vivoLoader', 'vivoCount',
    'vivoInput', 'vivoGenerate', 'vivoBuildStatus', 'vivoBuildBar', 'vivoResult',
    'vivoChatMessages', 'vivoChatInput', 'vivoChatSend', 'vivoChatClear', 'vivoChatLogs', 'vivoChatEmpty',
    'playerSpotify', 'playerYandex',
  ]) {
    assert.equal(html.split(`id="${id}"`).length - 1, 1, `expected exactly one #${id}`);
  }
  assert.equal(html.includes('vivoModeDescription'), false, 'mode split tabs must be removed');
  assert.equal(html.includes('vivoModeList'), false, 'mode split tabs must be removed');
  assert.match(html, /vivo-chat-chip\[data-prompt\]|class="vivo-chat-chip"/);
  assert.match(html, /data-nav="vivo"/);
  assert.match(html, /id="view-vivo"[^>]*data-view="vivo"/);
  assert.match(html, /connect-src 'none'/);
  assert.match(html, /VibeLauncher · 5\.5\.1 Express/);
  assert.equal((html.match(/5\.1\.0/g) || []).length, 0);

  const app = read('ui/js/app.js');
  assert.match(app, /import \{ VivoView \} from '\.\/vivo\.js'/);
  assert.match(app, /new VivoView\(\{ store, notify, navigate \}\)/);
  assert.match(app, /\bvivo:\s*\['/);
  assert.match(app, /data-view|navigate\('vivo'\)|vivoView\?\.show\(\)/);

  const preload = read('preload.js');
  assert.match(preload, /'vivo:progress'/);
  assert.match(preload, /vivo:\s*\{/);
  assert.match(preload, /status: \(\) => invoke\('vivo:status'\)/);
  assert.match(preload, /download: \(\) => invoke\('vivo:download'\)/);
  assert.match(preload, /build: \(data\) => invoke\('vivo:build', data\)/);
  assert.match(preload, /chat: \(data\) => invoke\('vivo:chat', data\)/);
  assert.match(preload, /openSource: \(source\) => invoke\('music:open-source', \{ source \}\)/);
  assert.match(preload, /openYandex: \(\) => invoke\('music:open-yandex'\)/);
  assert.match(preload, /on\(channel, callback\)/);

  const vivo = read('ui/js/vivo.js');
  assert.match(vivo, /vibe\.vivo\.status\(\)/);
  assert.match(vivo, /vibe\.vivo\.download\(\)/);
  assert.match(vivo, /vibe\.vivo\.build\(/);
  assert.match(vivo, /vibe\.vivo\.chat\(/);
  assert.equal(vivo.includes('vivoModeDescription'), false, 'renderer must not switch between modes');
  assert.match(vivo, /vibe\.on\?\.\('vivo:progress'/);
  assert.match(vivo, /loadVersions\(\{ preferred: result\.buildId \}\)/);

  const player = read('ui/js/player.js');
  for (const token of ["'spotify'", "'system'", "openSource(service)", "spotify-desktop", "'playerSpotify'"]) {
    assert.ok(player.includes(token), `player.js should reference ${token}`);
  }
  const smtc = read('resources/smtc.ps1');
  for (const token of ['-Group', '-Source', 'spotify-desktop', 'browser', 'sessions', 'browserYandexHint']) {
    assert.ok(smtc.includes(token), `smtc.ps1 should reference ${token}`);
  }
});

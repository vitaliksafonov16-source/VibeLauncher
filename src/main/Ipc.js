'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawn } = require('node:child_process');
const { ipcMain: electronIpcMain, dialog, shell, app, nativeImage } = require('electron');
const { APP_NAME, APP_VERSION, APP_BUILD, APP_CHANGELOG } = require('../shared/constants');
const { AccountError } = require('./AccountManager');
const { SettingsError } = require('./SettingsManager');
const { InstallError } = require('./InstallManager');

function serializeError(error) {
  const serialized = {
    code: error.code || error.name || 'ERROR',
    message: error.message || String(error),
  };
  if (error.code === 'MS_MINECRAFT_AUTH' && error.diagnostic
      && error.diagnostic.stage === 'minecraft-services'
      && Number.isInteger(error.diagnostic.httpStatus)) {
    serialized.diagnostic = {
      stage: error.diagnostic.stage,
      httpStatus: error.diagnostic.httpStatus,
      errorCode: typeof error.diagnostic.errorCode === 'string' ? error.diagnostic.errorCode : null,
      errorMessage: typeof error.diagnostic.errorMessage === 'string' ? error.diagnostic.errorMessage : null,
    };
  }
  return serialized;
}

function publicSkin(skin) {
  const { id, name, width, height, image, modifiedAt } = skin;
  return { id, name, width, height, image, modifiedAt };
}

function registerIpc({ getWindow, services, ipcMain = electronIpcMain, shell: shellOverride = null }) {
  // `shell` is injected in tests so external links and folder buttons can be
  // verified without a real Electron runtime.
  const shellApi = shellOverride || shell;
  const {
    paths, logger, accounts, elyby, microsoft, authProviders, versions, settings, install, launch, java, modrinth, loaders, skins, skinMod, music, accountSkins, packImporter, buildManager, modpackService, vivo, update, http,
    recentSessions,
  } = services;

  const handle = (channel, fn) => {
    ipcMain.handle(channel, async (event, ...args) => {
      const win = getWindow();
      if (!win || event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame) {
        return { ok: false, error: { code: 'FORBIDDEN', message: 'Unknown sender' } };
      }
      try {
        const value = await fn(event, ...args);
        if (value && typeof value === 'object' && typeof value.ok === 'boolean') return value;
        return { ok: true, data: value };
      } catch (error) {
        if (channel === 'auth:microsoft-login') {
          logger.warn('ipc', `${channel} failed (${error.code || 'ERROR'})`);
        } else if (!(error instanceof AccountError || error instanceof SettingsError || error instanceof InstallError)) {
          logger.error('ipc', `${channel} failed`, error);
        } else {
          logger.warn('ipc', `${channel}: ${error.message}`);
        }
        return { ok: false, error: serializeError(error) };
      }
    });
  };

  handle('app:info', () => ({
    name: APP_NAME,
    version: APP_VERSION,
    build: APP_BUILD,
    changelog: APP_CHANGELOG,
    dataRoot: paths.dataRoot,
    defaultGameDir: paths.defaultGameDir,
    platform: process.platform,
    versions: {
      electron: process.versions.electron,
      node: process.versions.node,
      chrome: process.versions.chrome,
    },
  }));

  const activeUser = () => accounts.getActiveUser() || elyby.getActiveUser() || microsoft.getActiveUser();

  handle('auth:session', async () => ({ user: activeUser() }));
  handle('auth:register', async (_event, payload) => {
    const user = await accounts.register(payload || {});
    if (elyby.getActiveUser()) await elyby.logout();
    if (microsoft.getActiveUser()) await microsoft.logout();
    recentSessions?.record(user);
    return { user };
  });
  handle('auth:login', async (_event, payload) => {
    const user = await accounts.login(payload || {});
    if (elyby.getActiveUser()) await elyby.logout();
    if (microsoft.getActiveUser()) await microsoft.logout();
    recentSessions?.record(user);
    return { user };
  });
  handle('auth:elyby-login', async (_event, payload) => {
    const user = await elyby.login(payload || {});
    if (microsoft.getActiveUser()) await microsoft.logout();
    recentSessions?.record(user);
    return { user };
  });
  handle('auth:microsoft-state', async () => microsoft.getPublicState());
  handle('auth:microsoft-login', async (event) => {
    const user = await microsoft.authenticate({
      onProgress: (progress) => {
        if (!event.sender.isDestroyed()) event.sender.send('auth:microsoft-progress', progress);
      },
    });
    if (accounts.getActiveUser()) await accounts.logout();
    if (elyby.getActiveUser()) await elyby.logout();
    recentSessions?.record(user);
    return { user };
  });
  handle('auth:microsoft-cancel', async () => microsoft.cancel());
  handle('auth:microsoft-callback', async (_event, payload) => {
    const url = typeof payload === 'string' ? payload : payload?.url;
    try {
      return microsoft.submitRedirectUrl(url);
    } catch (error) {
      if (error?.code === 'MS_AUTH_NOT_PENDING' && typeof microsoft.handleColdStartRedirect === 'function') {
        const user = await microsoft.handleColdStartRedirect(url);
        if (user) {
          if (accounts.getActiveUser()) await accounts.logout();
          if (elyby.getActiveUser()) await elyby.logout();
          recentSessions?.record(user);
          return { accepted: true, user };
        }
      }
      throw error;
    }
  });
  handle('auth:microsoft-logout', async () => microsoft.logout());
  handle('auth:microsoft-restore', async () => ({ user: await microsoft.restore() }));
  handle('auth:logout', async () => {
    if (accounts.getActiveUser()) return { user: null, ...(await accounts.logout()) };
    if (elyby.getActiveUser()) {
      await elyby.logout();
      return { user: null, ok: true };
    }
    if (microsoft.getActiveUser()) {
      await microsoft.logout();
      return { user: null, ok: true };
    }
    return { user: null, ...(await accounts.logout()) };
  });
  handle('auth:accounts', async () => ({ accounts: accounts.listUsers() }));
  handle('auth:recent-sessions', async () => {
    const sessions = [
      ...(recentSessions?.list?.() || []),
      ...accounts.listUsers(),
      elyby.getSavedPublicUser?.(),
      microsoft.getSavedPublicUser?.(),
    ].filter(Boolean);
    const unique = new Map();
    for (const user of sessions) {
      const key = `${user.provider}:${user.uuid || user.id}`;
      if (!unique.has(key) || String(user.lastLoginAt || '') > String(unique.get(key).lastLoginAt || '')) {
        unique.set(key, user);
      }
    }
    return {
      sessions: [...unique.values()]
        .sort((a, b) => String(b.lastLoginAt || '').localeCompare(String(a.lastLoginAt || '')))
        .slice(0, 6)
        .map(({ id, username, uuid, provider, lastLoginAt }) => ({ id, username, uuid, provider, lastLoginAt })),
    };
  });
  handle('auth:restore-provider', async (_event, payload) => {
    const provider = payload?.provider;
    if (provider === 'microsoft') {
      const user = await microsoft.restore({ activate: true });
      if (!user) return { user: null };
      if (accounts.getActiveUser()) await accounts.logout();
      if (elyby.getActiveUser()) await elyby.logout();
      recentSessions?.record(user);
      return { user };
    }
    if (provider === 'elyby') {
      const user = await elyby.restore();
      if (!user) return { user: null };
      if (accounts.getActiveUser()) await accounts.logout();
      if (microsoft.getActiveUser()) await microsoft.logout();
      recentSessions?.record(user);
      return { user };
    }
    return { user: null };
  });
  handle('auth:providers', async () => ({ providers: authProviders.list() }));

  handle('skins:list', async () => ({ skins: skins.list().map(publicSkin) }));
  handle('skins:import', async () => {
    const result = await dialog.showOpenDialog(getWindow(), {
      title: 'Выберите скин Minecraft',
      properties: ['openFile'],
      filters: [{ name: 'PNG image', extensions: ['png'] }],
    });
    if (result.canceled || !result.filePaths.length) return { cancelled: true };
    const skin = skins.import(result.filePaths[0]);
    skinMod.syncQuickSkinLibrary();
    return { skin: publicSkin(skin) };
  });
  handle('skins:remove', async (_event, payload) => {
    if (typeof payload?.id !== 'string' || !/^[0-9a-f]{32}$/i.test(payload.id)) {
      throw new Error('Некорректный идентификатор скина.');
    }
    skinMod.removeSkin(payload.id, settings.getGameDir());
    return skins.remove(payload.id);
  });
  handle('skins:apply', async (_event, payload) => {
    if (activeUser()?.provider !== 'microsoft') {
      throw new Error('Установить скин через Minecraft Services можно только для активного Microsoft-аккаунта.');
    }
    if (typeof payload?.id !== 'string' || !/^[0-9a-f]{32}$/i.test(payload.id)
        || !['classic', 'slim'].includes(payload.variant)) {
      throw new Error('Некорректные параметры скина.');
    }
    let image = skins.read(payload.id);
    const dimensions = { width: 0, height: 0 };
    try {
      const meta = skins.list().find((entry) => entry.id === payload.id);
      if (meta) { dimensions.width = meta.width; dimensions.height = meta.height; }
    } catch {}
    if (!((dimensions.width === 64 && dimensions.height === 64)
        || (dimensions.width === 64 && dimensions.height === 32))) {
      const normalized = nativeImage.createFromBuffer(image);
      if (normalized.isEmpty()) throw new Error('Не удалось прочитать PNG-скин.');
      image = normalized.resize({ width: 64, height: 64, quality: 'best' }).toPNG();
    }
    return microsoft.applySkin(image, payload.variant);
  });

  handle('music:list', async () => ({ tracks: music.list() }));
  handle('music:import', async () => {
    const result = await dialog.showOpenDialog(getWindow(), {
      title: 'Добавить музыку',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Аудио', extensions: ['mp3', 'ogg', 'wav', 'flac', 'm4a', 'aac'] }],
    });
    if (result.canceled || !result.filePaths.length) return { cancelled: true, tracks: music.list() };
    return { ...music.importFiles(result.filePaths) };
  });
  handle('music:remove', async (_event, payload) => music.remove(payload?.id));
  handle('music:open-folder', async () => {
    const error = await shellApi.openPath(music.musicDir);
    return { ok: !error, error };
  });
  handle('music:open-yandex', async () => {
    await shellApi.openExternal('https://music.yandex.ru/');
    return { ok: true };
  });
  const MUSIC_SOURCE_URLS = {
    yandex: 'https://music.yandex.ru/',
    spotify: 'https://open.spotify.com/',
    youtube: 'https://music.youtube.com/',
    soundcloud: 'https://soundcloud.com/',
    vk: 'https://vk.com/music',
    deezer: 'https://www.deezer.com/',
  };
  handle('music:open-source', async (_event, payload) => {
    const source = String(payload?.source || '').trim().toLowerCase();
    const url = MUSIC_SOURCE_URLS[source];
    if (!url) throw new Error('Неизвестный музыкальный сервис.');
    await shellApi.openExternal(url);
    return { source, url };
  });
  handle('music:smtc', async (_event, payload) => music.smtc(
    payload?.action || 'status',
    payload?.position === undefined ? -1 : Number(payload.position),
    String(payload?.source || ''),
    String(payload?.group || ''),
  ));
  handle('skins:account', async (_event, payload) => {
    const user = activeUser();
    if (!user) return { skin: null };
    const accountSkin = await accountSkins.getAccountSkin({
      user,
      versionId: String(payload?.versionId || ''),
      gameDir: settings.getGameDir(),
    });
    return { skin: accountSkin };
  });
  handle('skins:account-avatar', async (_event, payload) => {
    const user = activeUser();
    if (!user) return { skin: null };
    const accountSkin = await accountSkins.getAccountSkin({
      user,
      versionId: String(payload?.versionId || ''),
      gameDir: settings.getGameDir(),
    });
    return { skin: accountSkin };
  });
  handle('skins:install-mod', async (_event, payload) => {
    const user = activeUser();
    if (!user) throw new Error('Сначала войдите в аккаунт.');
    const versionId = String(payload?.versionId || '');
    const skinId = String(payload?.skinId || '');
    if (!versionId) throw new Error('Сначала выберите установленную сборку.');
    return skinMod.install({
      versionId,
      gameDir: settings.getGameDir(),
      skinId,
      username: user.username,
      settings: settings.get(),
    });
  });
  handle('skins:mod-status', async (_event, payload) => {
    const versionId = String(payload?.versionId || '');
    if (!versionId) return null;
    return skinMod.getStatus(versionId, settings.getGameDir());
  });
  handle('versions:list', async (_event, options) => {
    const data = await versions.load({ force: Boolean(options?.force) });
    const gameDir = settings.getGameDir();
    const baseInstalled = install.listInstalled(gameDir);
    const installed = new Set(baseInstalled);
    const builds = buildManager.list(gameDir).map((build) => {
      if (baseInstalled.includes(build.baseVersion)) installed.add(build.id);
      return {
        id: build.id,
        kind: 'build',
        type: 'modpack',
        typeLabel: 'MODPACK',
        name: build.name || build.id,
        baseVersion: build.baseVersion,
        loader: build.loader || 'vanilla',
        loaderVersion: build.loaderVersion || null,
        source: build.source || null,
        projectId: build.projectId || null,
        iconUrl: build.iconUrl || null,
        createdAt: build.createdAt || null,
        releaseTime: build.createdAt || null,
        latestRelease: false,
        latestSnapshot: false,
        order: -1,
      };
    });
    return { ...data, versions: [...builds, ...data.versions], installedIds: [...installed] };
  });
  handle('versions:details', async (_event, payload) => {
    const versionId = String(payload?.versionId || '');
    const gameDir = settings.getGameDir();
    const build = buildManager.resolve(versionId, gameDir);
    const targetVersionId = build?.baseVersion || versionId;
    const details = await versions.getDetails(targetVersionId, { gameDir, force: Boolean(payload?.force) });
    const status = install.getStatus(targetVersionId, gameDir);
    const javaMajor = versions.javaMajor(details);
    return {
      details: build ? { ...details, baseVersion: build.baseVersion } : details,
      status,
      javaMajor,
      installedJava: null,
      typeLabel: build ? 'MODPACK' : versions.normalizeType(details.type),
      releaseTime: build ? (build.createdAt || null) : (details.releaseTime || null),
      build: build || null,
    };
  });
  handle('versions:status', async (_event, payload) => {
    const versionId = String(payload?.versionId || '');
    const gameDir = settings.getGameDir();
    const build = buildManager.resolve(versionId, gameDir);
    if (build) return install.getStatus(build.baseVersion, gameDir);
    if (!versions.find(versionId)) throw new Error('Неизвестная версия.');
    return install.getStatus(versionId, gameDir);
  });

  handle('install:start', async (event, payload) => {
    const versionId = String(payload?.versionId || '');
    if (!versionId) throw new InstallError('NO_VERSION', 'Версия не выбрана.');
    const gameDir = settings.getGameDir();
    const build = buildManager.resolve(versionId, gameDir);
    const targetVersionId = build?.baseVersion || versionId;
    if (build && install.getStatus(targetVersionId, gameDir).state === 'installed') {
      return { status: install.getStatus(targetVersionId, gameDir), baseVersion: targetVersionId, upToDate: true };
    }
    const progress = (data) => {
      if (!event.sender.isDestroyed()) event.sender.send('install:progress', { versionId, ...data });
    };
    const result = await install.install({
      versionId: targetVersionId,
      gameDir,
      force: Boolean(payload?.force),
      onProgress: progress,
    });
    const { ok: _ok, ...rest } = result;
    return { ...rest, status: install.getStatus(targetVersionId, gameDir) };
  });
  handle('install:verify', async (event, payload) => {
    const versionId = String(payload?.versionId || '');
    const gameDir = settings.getGameDir();
    const build = buildManager.resolve(versionId, gameDir);
    const targetVersionId = build?.baseVersion || versionId;
    const progress = (data) => {
      if (!event.sender.isDestroyed()) event.sender.send('install:progress', { versionId, ...data });
    };
    return install.verify({ versionId: targetVersionId, gameDir, onProgress: progress });
  });
  handle('install:cancel', async () => {
    install.cancel();
    return { cancelled: true };
  });

  handle('launch:start', async (event, payload) => {
    const versionId = String(payload?.versionId || '');
    if (!versionId) throw new Error('Версия не выбрана.');
    const user = accounts.getActiveUser() || elyby.getLaunchAccount()
      || (microsoft.getActiveUser() ? await microsoft.getLaunchAccount() : null);
    if (!user) throw new Error('Сначала войдите в аккаунт VibeLauncher или Ely.by.');
    const gameDir = settings.getGameDir();
    const progress = (data) => {
      if (!event.sender.isDestroyed()) event.sender.send('launch:progress', { versionId, ...data });
    };
    const onLog = (data) => {
      if (!event.sender.isDestroyed()) event.sender.send('launch:log', { versionId, ...data });
    };
    const onExit = (data) => {
      if (!event.sender.isDestroyed()) event.sender.send('launch:exit', { versionId, ...data });
    };
    const result = await launch.launch({
      versionId,
      gameDir,
      settings: settings.get(),
      account: user,
      onLog,
      onExit,
      onProgress: progress,
    });
    const { ok: _ok, ...rest } = result;
    return rest;
  });
  handle('launch:stop', async () => launch.stop());
  handle('launch:state', async () => ({ running: launch.isRunning(), versionId: launch.running?.versionId || null }));

  handle('settings:get', async () => ({ settings: settings.get() }));
  handle('settings:save', async (_event, patch) => ({ settings: settings.save(patch || {}) }));
  handle('update:check', async (_event, payload) => update.check({ force: Boolean(payload?.force) }));
  handle('update:install', async (_event, payload) => {
    const result = await update.check({ force: true });
    if (!result.available || !result.url) throw new Error(result.error || 'Обновление не найдено.');
    const file = await update.download(result);
    const target = path.dirname(process.execPath);
    const command = `timeout /t 2 /nobreak >nul & "${file}" /S "/D=${target}"`;
    spawn('cmd.exe', ['/c', command], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
    setTimeout(() => app.quit(), 350);
    return { started: true, version: result.latest, file };
  });
  handle('theme:set-icon', async (_event, payload) => {
    const data = String(payload?.data || '');
    if (!data.startsWith('data:image/png;base64,')) return false;
    const image = nativeImage.createFromDataURL(data);
    if (image.isEmpty()) return false;
    getWindow()?.setIcon(image);
    return true;
  });
  handle('settings:choosePanorama', async () => {
    const result = await dialog.showOpenDialog(getWindow(), {
      title: 'Выберите панораму или скриншот мира',
      properties: ['openFile'],
      filters: [{ name: 'Изображение', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
    });
    if (result.canceled || !result.filePaths[0]) return { cancelled: true };
    const source = result.filePaths[0];
    const ext = path.extname(source).toLowerCase() || '.png';
    const destination = path.join(paths.configDir, `panorama${ext}`);
    fs.copyFileSync(source, destination);
    const mime = ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : ext === '.webp' ? 'image/webp' : 'image/png';
    return { path: destination, data: `data:${mime};base64,${fs.readFileSync(destination).toString('base64')}` };
  });
  handle('settings:panorama', async () => {
    const file = settings.get().panorama;
    if (!file || !fs.existsSync(file)) return { path: '', data: '' };
    const ext = path.extname(file).toLowerCase();
    const mime = ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : ext === '.webp' ? 'image/webp' : 'image/png';
    return { path: file, data: `data:${mime};base64,${fs.readFileSync(file).toString('base64')}` };
  });
  handle('settings:autoPanorama', async () => {
    const roots = [
      path.join(settings.getGameDir(), 'screenshots'),
      path.join(os.homedir(), 'AppData', 'Roaming', '.minecraft', 'screenshots'),
    ];
    const files = [];
    for (const root of roots) {
      try {
        for (const name of fs.readdirSync(root)) {
          if (!/\.(png|jpe?g|webp)$/i.test(name)) continue;
          const file = path.join(root, name);
          files.push({ file, at: fs.statSync(file).mtimeMs });
        }
      } catch {}
    }
    files.sort((a, b) => b.at - a.at);
    if (!files.length) throw new Error('Скриншоты не найдены. Сделай F2 в Minecraft.');
    const ext = path.extname(files[0].file).toLowerCase() || '.png';
    const destination = path.join(paths.configDir, `panorama${ext}`);
    fs.copyFileSync(files[0].file, destination);
    const mime = ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : ext === '.webp' ? 'image/webp' : 'image/png';
    return { path: destination, data: `data:${mime};base64,${fs.readFileSync(destination).toString('base64')}`, source: files[0].file };
  });
  handle('settings:chooseGameDir', async () => {
    const result = await dialog.showOpenDialog(getWindow(), {
      title: 'Выберите папку игры Minecraft',
      defaultPath: settings.getGameDir(),
      properties: ['openDirectory', 'createDirectory'],
    });
    if (result.canceled || !result.filePaths[0]) return { cancelled: true };
    return { path: result.filePaths[0] };
  });
  handle('settings:chooseJava', async () => {
    const result = await dialog.showOpenDialog(getWindow(), {
      title: 'Выберите java.exe',
      defaultPath: 'C:\\Program Files\\Java',
      properties: ['openFile'],
      filters: [{ name: 'Java', extensions: ['exe'] }],
    });
    if (result.canceled || !result.filePaths[0]) return { cancelled: true };
    let info;
    try { info = await java.probe(result.filePaths[0], { cache: false }); } catch (error) {
      throw new Error(`Выбранный файл не является рабочей Java: ${error.message}`);
    }
    return { path: result.filePaths[0], java: info };
  });
  handle('settings:detectJava', async () => ({ java: await java.detect() }));
  handle('settings:downloadJava', async (_event, payload) => {
    const major = Number(payload?.major);
    if (!Number.isInteger(major)) throw new Error('Укажите основную версию Java.');
    const info = await java.downloadRuntime(major);
    return { java: info };
  });

  handle('logs:list', async () => ({
    launcherLog: paths.logFile(),
    logs: logger.listGameLogs(),
  }));
  handle('logs:read', async (_event, payload) => logger.readGameLog(String(payload?.name || ''), 512 * 1024));
  handle('logs:openFolder', async () => {
    const error = await shellApi.openPath(paths.logsDir);
    if (error) throw new Error(error);
    return { path: paths.logsDir };
  });
  handle('app:openDataFolder', async () => {
    const error = await shellApi.openPath(paths.dataRoot);
    if (error) throw new Error(error);
    return { path: paths.dataRoot };
  });
  handle('app:openPath', async (_event, payload) => {
    const target = path.resolve(String(payload?.path || ''));
    const root = path.resolve(paths.dataRoot);
    if (target !== root && !target.startsWith(root + path.sep)) throw new Error('Открывать можно только файлы VibeLauncher.');
    if (!fs.existsSync(target)) throw new Error('Файл не найден.');
    const error = await shellApi.openPath(target);
    if (error) throw new Error(error);
    return { path: target };
  });
  handle('app:quit', async () => {
    app.quit();
    return true;
  });
  handle('window:set-glass', async (_event, payload) => {
    const mode = ['off', 'soft', 'frosted', 'ultra'].includes(payload?.mode) ? payload.mode : 'soft';
    // Glass presets are rendered entirely in CSS on an opaque window. Native
    // acrylic used to tint the whole app grey and leak the desktop through.
    try { getWindow()?.setBackgroundMaterial('none'); } catch {}
    return { mode };
  });
  handle('window:minimize', async () => {
    getWindow()?.minimize();
    return true;
  });
  handle('window:maximize', async () => {
    const win = getWindow();
    if (!win) return { maximized: false };
    if (win.isMaximized()) win.unmaximize();
    else win.maximize();
    return { maximized: win.isMaximized() };
  });
  handle('window:close', async () => {
    getWindow()?.close();
    return true;
  });
  handle('window:state', async () => ({
    maximized: Boolean(getWindow()?.isMaximized()),
    fullscreen: Boolean(getWindow()?.isFullScreen()),
  }));
  handle('loaders:state', async (_event, payload) => {
    const versionId = String(payload?.versionId || '');
    if (!versionId) return null;
    return loaders.getState(versionId, settings.getGameDir());
  });
  handle('loaders:switch', async (_event, payload) => {
    const versionId = String(payload?.versionId || '');
    if (!versionId) throw new Error('Сначала выберите установленную сборку.');
    return loaders.switchLoader({
      versionId,
      gameDir: settings.getGameDir(),
      settings: settings.get(),
      target: String(payload?.target || 'fabric'),
      acceptRemoval: Boolean(payload?.acceptRemoval),
    });
  });
  handle('content:mods-toggle', async (_event, payload) => {
    const versionId = String(payload?.versionId || '');
    if (!versionId) throw new Error('Сначала выберите установленную сборку.');
    const gameDir = settings.getGameDir();
    return loaders.setModsEnabled(versionId, gameDir, Boolean(payload?.enabled));
  });
  handle('content:mod-toggle', async (_event, payload) => {
    const versionId = String(payload?.versionId || '');
    const name = path.basename(String(payload?.name || ''));
    if (!versionId || !name) throw new Error('Не выбран мод.');
    const gameDir = settings.getGameDir();
    const dir = paths.instanceSubdir(versionId, 'mods', gameDir);
    const current = path.join(dir, name);
    if (!fs.existsSync(current)) throw new Error('Файл мода не найден.');
    let next;
    if (payload?.enabled) {
      if (!name.toLowerCase().endsWith('.disabled')) return { enabled: true, name };
      next = path.join(dir, name.slice(0, -'.disabled'.length));
    } else {
      if (name.toLowerCase().endsWith('.disabled')) return { enabled: false, name };
      next = path.join(dir, `${name}.disabled`);
    }
    fs.renameSync(current, next);
    return { enabled: Boolean(payload?.enabled), name: path.basename(next) };
  });
  handle('content:scan', async (_event, payload) => {
    const gameDir = settings.getGameDir();
    const versionId = String(payload?.versionId || '');
    if (!versionId) return { versionId: null, instancePath: null, error: 'Сначала выберите версию Minecraft.' };
    const instanceDir = paths.ensureInstance(versionId, gameDir);
    const modsEnabled = fs.existsSync(path.join(instanceDir, 'mods'));
    const modsFolder = modsEnabled ? path.join(instanceDir, 'mods') : path.join(instanceDir, 'mods.off');
    const folders = {
      mods: modsFolder,
      shaderpacks: path.join(instanceDir, 'shaderpacks'),
      resourcepacks: path.join(instanceDir, 'resourcepacks'),
      saves: path.join(instanceDir, 'saves'),
    };
    const result = { versionId, instancePath: instanceDir, gameDir };
    result.modsEnabled = modsEnabled;
    result.modsOff = fs.existsSync(path.join(instanceDir, 'mods.off'));
    for (const [type, folder] of Object.entries(folders)) {
      try {
        await fs.promises.mkdir(folder, { recursive: true });
        const entries = await fs.promises.readdir(folder, { withFileTypes: true });
        const matching = entries.filter((entry) => entry.isDirectory() || (type === 'mods' ? /\.(jar|zip)(\.disabled)?$/i : /\.(jar|zip)$/i).test(entry.name));
        const names = matching.slice(0, 200).map((entry) => entry.name);
        result[type] = { path: folder, count: matching.length, names, truncated: matching.length > names.length };
      } catch (error) {
        result[type] = { path: folder, count: 0, names: [], error: error.message };
      }
    }
    return result;
  });
  handle('content:open', async (_event, payload) => {
    const allowed = new Set(['mods', 'shaderpacks', 'resourcepacks', 'saves', 'game']);
    const type = String(payload?.type || '');
    if (!allowed.has(type)) throw new Error('Неизвестная папка.');
    const gameDir = settings.getGameDir();
    const versionId = String(payload?.versionId || '');
    const instanceDir = versionId ? paths.ensureInstance(versionId, gameDir) : gameDir;
    const folder = type === 'game' ? instanceDir : path.join(instanceDir, type);
    fs.mkdirSync(folder, { recursive: true });
    const error = await shellApi.openPath(folder);
    if (error) throw new Error(error);
    return { path: folder, versionId: versionId || null };
  });
  handle('content:import-pack', async (event, payload) => {
    const versionId = String(payload?.versionId || '');
    const gameDir = settings.getGameDir();
    const selectedBuild = versionId ? buildManager.resolve(versionId, gameDir) : null;
    const result = await dialog.showOpenDialog(getWindow(), {
      title: 'Импорт .mcpack / .mrpack',
      properties: ['openFile'],
      filters: [{ name: 'Minecraft pack', extensions: ['mcpack', 'mrpack', 'zip'] }],
    });
    if (result.canceled || !result.filePaths.length) return { cancelled: true };
    const file = result.filePaths[0];
    if (modpackService.isMrpack(file)) {
      return modpackService.importFile({
        file,
        gameDir,
        fallbackVersionId: selectedBuild?.baseVersion || versionId,
        source: 'mrpack',
        onProgress: (data) => {
          if (!event.sender.isDestroyed()) event.sender.send('pack:progress', { source: 'file', ...data });
        },
      });
    }
    if (!versionId) throw new Error('Сначала выберите установленную сборку.');
    return packImporter.importFile(file, { versionId, gameDir });
  });
  handle('modrinth:search', async (_event, payload) => {
    const gameDir = settings.getGameDir();
    const versionId = String(payload?.versionId || '');
    const gameVersion = String(payload?.gameVersion || '');
    const build = (versionId && buildManager.resolve(versionId, gameDir))
      || (gameVersion && buildManager.resolve(gameVersion, gameDir))
      || null;
    const loaders = build && ['fabric', 'forge'].includes(build.loader) && payload?.type === 'mods'
      ? [build.loader]
      : null;
    return modrinth.search({
      ...(payload || {}),
      ...(build ? { gameVersion: build.baseVersion } : {}),
      ...(loaders ? { loaders } : {}),
    });
  });
  handle('packs:list', async () => {
    const gameDir = settings.getGameDir();
    return buildManager.list(gameDir).map((build) => ({
      ...build,
      path: paths.instanceDir(build.id, gameDir),
    }));
  });
  handle('packs:open', async (_event, payload) => {
    const gameDir = settings.getGameDir();
    const buildId = String(payload?.buildId || '');
    const dir = buildId ? buildManager.path(buildId, gameDir) : String(payload?.path || '');
    const instancesRoot = paths.instancesDir(gameDir);
    if (!dir || !dir.startsWith(instancesRoot + path.sep) || !fs.existsSync(dir)) throw new Error('Папка сборки не найдена.');
    const error = await shellApi.openPath(dir);
    if (error) throw new Error(error);
    return true;
  });
  handle('builds:folder', async (_event, payload) => {
    const gameDir = settings.getGameDir();
    const buildId = String(payload?.buildId || '');
    const dir = buildManager.path(buildId, gameDir);
    if (!dir || !fs.existsSync(dir)) throw new Error('Отдельная сборка не найдена.');
    const error = await shellApi.openPath(dir);
    if (error) throw new Error(error);
    return { path: dir };
  });
  handle('builds:remove', async (_event, payload) => {
    const buildId = String(payload?.buildId || '');
    if (!buildId) throw new Error('Не выбрана сборка.');
    const gameDir = settings.getGameDir();
    const build = buildManager.resolve(buildId, gameDir);
    if (!build) throw new Error('Удалить можно только отдельную сборку (modpack).');
    if (launch.running?.versionId === buildId) throw new Error('Сборка запущена. Закройте Minecraft перед удалением.');
    return buildManager.remove(buildId, gameDir);
  });
  handle('modrinth:install-modpack', async (event, payload) => {
    const requestedId = String(payload?.versionId || '');
    if (!requestedId) throw new Error('Сначала выберите версию Minecraft или сборку.');
    const projectId = String(payload?.projectId || '');
    const gameDir = settings.getGameDir();
    const selectedBuild = buildManager.resolve(requestedId, gameDir);
    const baseVersion = selectedBuild?.baseVersion || requestedId;
    const list = await modrinth.versions(projectId, baseVersion);
    const supported = new Set(['fabric', 'forge', 'vanilla']);
    const withPack = list.filter((item) => (item.files || []).some((file) => /\.mrpack$/i.test(file.filename)));
    const version = withPack.find((item) => !Array.isArray(item.loaders)
      || !item.loaders.length
      || item.loaders.some((loader) => supported.has(loader)))
      || withPack.find((item) => !Array.isArray(item.loaders) || !item.loaders.length)
      || null;
    const file = version?.files?.find((entry) => /\.mrpack$/i.test(entry.filename));
    if (!file) throw new Error('У этой сборки нет .mrpack для выбранной версии Minecraft.');
    const temp = path.join(app.getPath('temp'), `vibe-modpack-${Date.now()}.mrpack`);
    try {
      await http.download(file.url, temp, { sha1: file.hashes?.sha1, size: file.size });
      return await modpackService.importFile({
        file: temp,
        gameDir,
        fallbackVersionId: baseVersion,
        source: 'modrinth',
        projectId,
        modrinthVersionId: version.id || null,
        iconUrl: payload?.iconUrl ? String(payload.iconUrl) : null,
        onProgress: (data) => {
          if (!event.sender.isDestroyed()) event.sender.send('pack:progress', { projectId, ...data });
        },
      });
    } finally {
      try { fs.rmSync(temp, { force: true }); } catch {}
    }
  });
  handle('modrinth:install', async (_event, payload) => {
    const versionId = String(payload?.versionId || '');
    if (!versionId) throw new Error('Сначала выберите версию Minecraft.');
    const target = String(payload?.target || 'mods');
    const gameDir = settings.getGameDir();
    const build = buildManager.resolve(versionId, gameDir);
    let loaderFilter = null;
    if (target === 'mods') {
      if (loaders.getFabric(versionId, gameDir)) loaderFilter = ['fabric'];
      else if (loaders.getForge(versionId, gameDir)) loaderFilter = ['forge'];
      else if (build?.loader === 'fabric') loaderFilter = ['fabric'];
      else if (build?.loader === 'forge') loaderFilter = ['forge'];
    }
    return modrinth.install({
      projectId: String(payload?.projectId || ''),
      versionId,
      target,
      gameVersion: build?.baseVersion || versionId,
      gameDir,
      loaders: loaderFilter,
    });
  });
  handle('vivo:status', async () => {
    if (!vivo) throw new Error('VivoAsst недоступен в этой сборке.');
    return vivo.status();
  });
  handle('vivo:download', async (event) => {
    if (!vivo) throw new Error('VivoAsst недоступен в этой сборке.');
    return vivo.downloadModel((data) => {
      if (!event.sender.isDestroyed()) event.sender.send('vivo:progress', data);
    });
  });
  handle('vivo:build', async (event, payload) => {
    if (!vivo) throw new Error('VivoAsst недоступен в этой сборке.');
    return vivo.build(payload || {}, (data) => {
      if (!event.sender.isDestroyed()) event.sender.send('vivo:progress', data);
    });
  });
  handle('vivo:chat', async (event, payload) => {
    if (!vivo) throw new Error('VivoAsst недоступен в этой сборке.');
    return vivo.chat(payload || {}, (data) => {
      if (!event.sender.isDestroyed()) event.sender.send('vivo:progress', data);
    });
  });
  handle('loaders:performance', async (event, payload) => {
    const versionId = String(payload?.versionId || '');
    if (!versionId) throw new Error('Сначала выберите версию Minecraft.');
    const gameDir = settings.getGameDir();
    const progress = (data) => {
      if (!event.sender.isDestroyed()) event.sender.send('launch:progress', { versionId, ...data });
    };
    return loaders.installPerformance({ versionId, gameDir, onProgress: progress });
  });
  handle('loaders:forge', async (event, payload) => {
    const versionId = String(payload?.versionId || '');
    if (!versionId) throw new Error('Сначала выберите версию Minecraft.');
    const gameDir = settings.getGameDir();
    const progress = (data) => {
      if (!event.sender.isDestroyed()) event.sender.send('launch:progress', { versionId, ...data });
    };
    return loaders.installForge({ versionId, gameDir, settings: settings.get(), onProgress: progress });
  });
  handle('app:version', async () => ({ name: APP_NAME, version: APP_VERSION }));

  ipcMain.on('renderer:ready', (event) => {
    const win = getWindow();
    if (!win || event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame) return;
    logger.info('ui', 'Renderer ready');
  });

  return () => {
    for (const channel of [
      'app:info', 'auth:session', 'auth:register', 'auth:login', 'auth:elyby-login', 'auth:microsoft-state',
      'auth:microsoft-login', 'auth:microsoft-cancel', 'auth:microsoft-callback', 'auth:microsoft-logout', 'auth:microsoft-restore',
      'auth:logout', 'auth:accounts', 'auth:recent-sessions', 'auth:restore-provider', 'auth:providers',
      'skins:list', 'skins:import', 'skins:remove', 'skins:apply', 'skins:install-mod', 'skins:mod-status', 'skins:account', 'skins:account-avatar',
      'music:list', 'music:import', 'music:remove', 'music:open-folder', 'music:open-yandex', 'music:open-source', 'music:smtc',
      'vivo:status', 'vivo:download', 'vivo:build', 'vivo:chat',
      'versions:list', 'versions:details', 'versions:status',
      'install:start', 'install:verify', 'install:cancel',
      'launch:start', 'launch:stop', 'launch:state',
      'settings:get', 'settings:save', 'settings:chooseGameDir', 'settings:chooseJava', 'settings:choosePanorama', 'settings:panorama', 'settings:autoPanorama', 'theme:set-icon', 'update:check', 'update:install', 'window:set-glass',
      'settings:detectJava', 'settings:downloadJava',
      'logs:list', 'logs:read', 'logs:openFolder',
      'app:openDataFolder', 'app:openPath', 'app:quit', 'app:version',
      'window:minimize', 'window:maximize', 'window:close', 'window:state',
      'content:scan', 'content:open', 'content:import-pack', 'content:mods-toggle', 'content:mod-toggle', 'packs:list', 'packs:open', 'builds:folder', 'builds:remove', 'modrinth:search', 'modrinth:install', 'modrinth:install-modpack', 'loaders:performance', 'loaders:forge', 'loaders:state', 'loaders:switch',
    ]) {
      ipcMain.removeHandler(channel);
    }
  };
}

module.exports = { registerIpc, serializeError };

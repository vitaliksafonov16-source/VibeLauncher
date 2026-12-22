'use strict';

const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { pathToFileURL } = require('node:url');
const { app, BrowserWindow, dialog, session, safeStorage, shell, Notification } = require('electron');
const { APP_NAME, APP_VERSION, APP_BUILD } = require('./src/shared/constants');
const { AppPaths } = require('./src/main/AppPaths');
const { LogManager } = require('./src/main/LogManager');
const { Database } = require('./src/main/Database');
const { HttpClient } = require('./src/main/HttpClient');
const { AccountManager } = require('./src/main/AccountManager');
const { CloudAccounts } = require('./src/main/CloudAccounts');
const { UpdateService } = require('./src/main/UpdateService');
const { AuthProviderRegistry } = require('./src/main/auth/AuthProvider');
const { LocalVibeAuthProvider } = require('./src/main/auth/LocalVibeAuthProvider');
const { MicrosoftAuthProvider } = require('./src/main/auth/MicrosoftAuthProvider');
const { ElyByAuthProvider } = require('./src/main/auth/ElyByAuthProvider');
const { SettingsManager } = require('./src/main/SettingsManager');
const { VersionManager } = require('./src/main/VersionManager');
const { DownloadManager } = require('./src/main/DownloadManager');
const { JavaManager } = require('./src/main/JavaManager');
const { InstallManager } = require('./src/main/InstallManager');
const { LaunchManager } = require('./src/main/LaunchManager');
const { ModrinthClient } = require('./src/main/ModrinthClient');
const { LoaderManager } = require('./src/main/LoaderManager');
const { SkinManager } = require('./src/main/SkinManager');
const { SkinModManager } = require('./src/main/SkinModManager');
const { MusicLibrary } = require('./src/main/MusicLibrary');
const { AccountSkinService } = require('./src/main/AccountSkinService');
const { PackImporter } = require('./src/main/PackImporter');
const { BuildManager } = require('./src/main/BuildManager');
const { ModpackService } = require('./src/main/ModpackService');
const { RecentSessionsManager } = require('./src/main/RecentSessionsManager');
const { VivoAsstManager } = require('./src/main/VivoAsstManager');
const { registerIpc } = require('./src/main/Ipc');
const { AUTH_PROTOCOL, registerWindowsProtocol, createAuthBridge } = require('./src/main/auth/AuthProtocol');

app.setName(APP_NAME);
app.setAppUserModelId('com.vibelauncher.launcher');

let notifiedUpdateVersion = '';

function showUpdateNotification(result) {
  if (!result?.available || !result.latest || notifiedUpdateVersion === result.latest) return;
  notifiedUpdateVersion = result.latest;
  try {
    if (!Notification.isSupported()) return;
    const notification = new Notification({
      title: `VibeLauncher ${result.latest}`,
      body: (result.notes || 'Доступно обновление лаунчера').slice(0, 180),
      icon: fs.existsSync(path.join(__dirname, 'build', 'icon.png')) ? path.join(__dirname, 'build', 'icon.png') : undefined,
      silent: false,
    });
    notification.on('click', () => {
      if (!mainWindow || mainWindow.isDestroyed()) return;
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
      mainWindow.webContents.send('update:available', result);
    });
    notification.show();
    services?.logger?.info('update', `Windows toast shown for ${result.latest}`);
  } catch (error) {
    services?.logger?.warn('update', `Windows notification failed: ${error.message}`);
  }
}
// The launcher ships a local, CSP-restricted UI only. Disabling Chromium's OS
// sandbox avoids file:// navigation failures on locked-down Windows profiles.
app.commandLine.appendSwitch('no-sandbox');
// GPU compositing keeps the glass panels, shadows and view switches smooth.
// Software rendering made every backdrop blur run on the CPU and caused the
// tab-switching stutter reported in 4.0.0.
app.commandLine.appendSwitch('enable-gpu-rasterization');
app.commandLine.appendSwitch('enable-zero-copy');
app.commandLine.appendSwitch('ignore-gpu-blocklist');
let mainWindow = null;
let services = null;
let cleanupIpc = null;

const authBridge = createAuthBridge({
  getMicrosoft: () => services?.microsoft,
  logger: {
    info: (message) => services?.logger?.info('microsoft', message),
    warn: (message) => services?.logger?.warn('microsoft', message),
  },
});
authBridge.handleArgs(process.argv, 'argv');

let authProtocolRegistered = false;
let authProtocolError = '';
function registerAuthProtocol() {
  const appPath = path.resolve(process.argv[1] || '.');
  const extraArgs = app.isPackaged ? [] : [appPath];
  authProtocolError = '';
  let ok = false;
  // On Windows write the HKCU URL handler directly first. Electron's helper
  // can silently leave a stale executable in place (for example an older
  // portable copy) or fail when the process runs at low integrity.
  if (process.platform === 'win32') {
    try {
      ok = registerWindowsProtocol(AUTH_PROTOCOL, process.execPath, extraArgs, {
        onError: (message) => { authProtocolError = message; },
      });
    } catch (error) {
      authProtocolError = error.message;
    }
  }
  if (!ok) {
    try {
      const electronOk = app.isPackaged
        ? app.setAsDefaultProtocolClient(AUTH_PROTOCOL)
        : app.setAsDefaultProtocolClient(AUTH_PROTOCOL, process.execPath, [appPath]);
      if (electronOk) ok = true;
      else if (!authProtocolError) authProtocolError = 'setAsDefaultProtocolClient returned false';
    } catch (error) {
      if (!authProtocolError) authProtocolError = error.message;
    }
  }
  return ok;
}

app.on('open-url', (event, url) => {
  event.preventDefault();
  authBridge.enqueue(url, 'open-url');
});

function pickWritableDataRoot() {
  const portableMarker = path.join(path.dirname(process.execPath), 'VibeLauncher.portable');
  const candidates = fs.existsSync(portableMarker)
    ? [path.join(path.dirname(process.execPath), 'data')]
    : [];
  candidates.push(
    path.join(app.getPath('appData'), APP_NAME),
    path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), APP_NAME),
    path.join(os.homedir(), '.vibelauncher'),
    path.join(os.tmpdir(), 'VibeLauncher'),
  );
  for (const candidate of candidates) {
    try {
      fs.mkdirSync(candidate, { recursive: true });
      const probe = path.join(candidate, `.write-test-${process.pid}`);
      fs.writeFileSync(probe, 'ok', 'utf8');
      fs.rmSync(probe, { force: true });
      return candidate;
    } catch {}
  }
  return path.join(os.tmpdir(), 'VibeLauncher');
}

const DATA_ROOT = process.env.VIBE_DATA_DIR
  ? path.resolve(process.env.VIBE_DATA_DIR)
  : (app.isPackaged ? pickWritableDataRoot() : path.join(__dirname, '.runtime'));
const ELECTRON_USER_DATA = process.env.VIBE_USER_DATA
  ? path.resolve(process.env.VIBE_USER_DATA)
  : path.join(DATA_ROOT, 'electron');
try { fs.mkdirSync(ELECTRON_USER_DATA, { recursive: true }); } catch {}
app.setPath('userData', ELECTRON_USER_DATA);

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

function createWindow() {
  const iconPath = path.join(__dirname, 'build', 'icon.png');
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 1060,
    minHeight: 680,
    show: false,
    frame: false,
    // Opaque window: per-pixel transparency forced every glass panel into its
    // own composited surface and stuttered on Windows. The UI paints its own
    // theme-tinted gradient, so no native acrylic is applied (it made the
    // window reveal the desktop and broke accent colors).
    transparent: false,
    backgroundColor: '#0b0716',
    roundedCorners: true,
    hasShadow: true,
    title: `${APP_NAME} ${APP_VERSION}`,
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      devTools: true,
    },
  });

  mainWindow.setMenuBarVisibility(false);
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith('file://')) event.preventDefault();
  });
  mainWindow.webContents.on('will-attach-webview', (event) => event.preventDefault());
  mainWindow.webContents.session.setPermissionRequestHandler((_webContents, _permission, callback) => callback(false));

  mainWindow.once('ready-to-show', () => {
    // Glass presets are CSS-only on an opaque window; never request native acrylic.
    mainWindow.show();
  });
  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  // Use pathToFileURL instead of loadFile: Chromium on Windows rejects the
  // backslash file:// URLs that loadFile can produce (ERR_FAILED -2).
  const indexHtml = path.join(__dirname, 'ui', 'index.html');
  const indexUrl = pathToFileURL(indexHtml).href;
  mainWindow.loadURL(indexUrl).catch(async (primaryError) => {
    services?.logger?.error('ui', `loadURL failed for ${indexUrl}`, primaryError);
    try {
      services?.logger?.warn('ui', 'Retrying renderer with loadFile fallback');
      await mainWindow.loadFile(indexHtml);
    } catch (fallbackError) {
      services?.logger?.error('ui', `loadFile fallback failed for ${indexHtml}`, fallbackError);
      dialog.showErrorBox(
        `${APP_NAME}: ошибка интерфейса`,
        `Не удалось загрузить ${indexHtml}\n\nloadURL: ${primaryError.message}\nloadFile: ${fallbackError.message}`,
      );
    }
  });

  if (process.env.VIBE_SMOKE || (!app.isPackaged && process.env.VIBE_E2E_SCRIPT)) {
    mainWindow.webContents.once('did-finish-load', async () => {
      await new Promise((resolve) => setTimeout(resolve, 6000));
      try {
        if (process.env.VIBE_E2E_SCRIPT) {
          const script = fs.readFileSync(process.env.VIBE_E2E_SCRIPT, 'utf8');
          const result = await mainWindow.webContents.executeJavaScript(script, true);
          console.log('E2E_RESULT', JSON.stringify(result));
          await new Promise((resolve) => setTimeout(resolve, 2500));
        }
        const image = await mainWindow.webContents.capturePage();
        fs.writeFileSync(path.join(__dirname, process.env.VIBE_SCREENSHOT || 'smoke.png'), image.toPNG());
        const snapshot = await mainWindow.webContents.executeJavaScript(
          '({ title: document.title, text: document.body.innerText.slice(0, 6000), version: document.getElementById("appVersion")?.textContent })',
          true,
        );
        console.log('SMOKE_STATE', JSON.stringify(snapshot));
      } catch (error) {
        console.error('SMOKE_ERROR', error);
      }
      app.quit();
    });
  }
}

function createServices() {
  const dataRoot = DATA_ROOT;
  const paths = new AppPaths(dataRoot, dataRoot);
  paths.ensureBase();
  const recentSessions = new RecentSessionsManager({ paths });

  const logger = new LogManager(paths.logFile(), {
    paths,
    onLine: (line) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('app:log', line);
      }
    },
  });
  logger.info('app', `${APP_NAME} ${APP_VERSION} starting (${APP_BUILD})`);
  logger.info('app', `Data root: ${paths.dataRoot}`);
  logger.info('app', `Electron ${process.versions.electron}, Node ${process.versions.node}, Chrome ${process.versions.chrome}`);

  const db = new Database(paths.databaseFile, logger);
  const http = new HttpClient({ logger });
  const cloudAccounts = new CloudAccounts({ logger });
  const accounts = new AccountManager({ db, paths, logger, cloudAccounts });
  const elyby = new ElyByAuthProvider({ paths, http, logger, accounts });
  const microsoft = new MicrosoftAuthProvider({
    paths,
    http,
    logger,
    safeStorage,
    shell,
    // Retry registration before a sign-in in case the first attempt ran
    // before the network/registry was ready or the executable was updated.
    protocolReady: () => {
      if (authProtocolRegistered) return true;
      authProtocolRegistered = registerAuthProtocol();
      if (authProtocolRegistered) {
        logger.info('microsoft', 'Custom authentication URI handler registered');
      } else {
        logger.warn('microsoft', `Custom authentication URI registration failed.${authProtocolError ? ` (${authProtocolError})` : ''}`);
      }
      return authProtocolRegistered;
    },
  });
  if (!authProtocolRegistered) logger.warn('microsoft', `Custom authentication URI registration failed.${authProtocolError ? ` (${authProtocolError})` : ''}`);
  const authProviders = new AuthProviderRegistry([
    new LocalVibeAuthProvider(accounts),
    microsoft,
    elyby,
  ]);
  const settings = new SettingsManager({ db, paths, logger });
  settings.load();
  const update = new UpdateService({
    settings,
    logger,
    appVersion: APP_VERSION,
    installDir: path.dirname(app.getPath('exe')),
  });

  const java = new JavaManager({
    paths,
    logger,
    http,
    onProgress: (data) => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('java:progress', data);
    },
  });
  const versions = new VersionManager({ paths, logger, http });
  const download = new DownloadManager({ logger, http });
  const install = new InstallManager({ paths, versionManager: versions, downloadManager: download, http, db, logger });
  const modrinth = new ModrinthClient({ http, paths, logger });
  const buildManager = new BuildManager({ paths, logger, installManager: install });
  const loaders = new LoaderManager({ paths, http, logger, installManager: install, modrinth, javaManager: java, versionManager: versions, buildManager });
  const skins = new SkinManager({ paths });
  const skinMod = new SkinModManager({ paths, skins, loaders, installManager: install, logger, appRoot: app.getAppPath(), modrinth, buildManager });
  skinMod.syncQuickSkinLibrary();
  const music = new MusicLibrary({ paths, logger, appRoot: app.getAppPath() });
  const accountSkins = new AccountSkinService({ paths, http, logger, skins, skinMod, microsoft });
  const packImporter = new PackImporter({ paths, http, logger });
  const modpackService = new ModpackService({ paths, logger, packImporter, buildManager, installManager: install, loaderManager: loaders, versionManager: versions, settings });
  const vivo = new VivoAsstManager({
    paths,
    logger,
    http,
    appRoot: app.getAppPath(),
    modrinth,
    buildManager,
    loaders,
    installManager: install,
    versionManager: versions,
    settings,
  });
  const launch = new LaunchManager({ paths, versionManager: versions, installManager: install, javaManager: java, http, logger, loaderManager: loaders, skinMod, buildManager });

  return { paths, logger, db, http, accounts, elyby, microsoft, authProviders, settings, java, versions, download, install, launch, modrinth, loaders, skins, skinMod, music, accountSkins, packImporter, buildManager, modpackService, vivo, recentSessions, update };
}

async function startup() {
  // Register after Electron is ready: calling the Windows registration helper
  // before app.whenReady() can fail and leave the protocol pointed at an old
  // executable (for example, a previous portable copy).
  authProtocolRegistered = registerAuthProtocol();
  services = createServices();
  app.setAboutPanelOptions({
    applicationName: APP_NAME,
    applicationVersion: APP_VERSION,
    copyright: 'VibeLauncher',
  });
  let anotherProviderRestored = false;
  try {
    const restored = await services.accounts.restore();
    if (restored) {
      anotherProviderRestored = true;
      services.recentSessions.record(restored);
      services.logger.info('app', `Session restored for ${restored.username}`);
    } else {
      const external = await services.elyby.restore();
      if (external) {
        anotherProviderRestored = true;
        services.recentSessions.record(external);
        services.logger.info('app', `Ely.by session restored for ${external.username}`);
      }
    }
  } catch (error) {
    services.logger.error('accounts', 'Failed to restore session', error);
  }
  const restoredMicrosoft = await services.microsoft.restore({ activate: !anotherProviderRestored });
  if (restoredMicrosoft) {
    services.recentSessions.record(restoredMicrosoft);
    services.logger.info('app', `Microsoft session restored for ${restoredMicrosoft.username}`);
  }
  const microsoftBeforeCallback = services.microsoft.getActiveUser();
  await authBridge.flush('startup-ready');
  const microsoftAfterCallback = services.microsoft.getActiveUser();
  if (microsoftAfterCallback && !microsoftBeforeCallback) {
    // A cold-start protocol callback finished a sign-in before the window
    // existed. Make Microsoft the active provider and remember the account.
    if (services.accounts.getActiveUser()) await services.accounts.logout();
    if (services.elyby.getActiveUser()) await services.elyby.logout();
    services.recentSessions.record(microsoftAfterCallback);
    services.logger.info('app', `Microsoft session completed from callback for ${microsoftAfterCallback.username}`);
  }
  cleanupIpc = registerIpc({ getWindow: () => mainWindow, services });
  createWindow();
  setTimeout(() => {
    services.update.check().then((result) => {
      if (result.available && mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('update:available', result);
      }
      showUpdateNotification(result);
    }).catch(() => {});
  }, 8000);  services.versions.load()
    .then((data) => {
      const preferred = services.settings.get().lastVersionId || data.latest?.release;
      if (preferred) services.versions.getDetails(preferred, { gameDir: services.settings.getGameDir() }).catch(() => {});
    })
    .catch((error) => services.logger.warn('versions', `Startup prefetch failed: ${error.message}`));
}

app.whenReady().then(startup).catch((error) => {
  try { services?.logger?.error('startup', 'Fatal startup error', error); } catch {}
  dialog.showErrorBox(`${APP_NAME}: ошибка запуска`, error.stack || error.message || String(error));
  app.quit();
});

app.on('second-instance', (_event, commandLine) => {
  const hadPendingSignIn = Boolean(services?.microsoft?.pending);
  const hadMicrosoftUser = Boolean(services?.microsoft?.getActiveUser?.());
  authBridge.handleArgs(commandLine, 'second-instance');
  // If this process has no in-memory pending sign-in (for example the user
  // restarted the launcher while the browser tab stayed open), finish the
  // exchange from the persisted PKCE state.
  authBridge.flush('second-instance').then(async () => {
    const user = services?.microsoft?.getActiveUser?.();
    if (!user || hadMicrosoftUser || hadPendingSignIn) return;
    try { if (services.accounts.getActiveUser()) await services.accounts.logout(); } catch {}
    try { if (services.elyby.getActiveUser()) await services.elyby.logout(); } catch {}
    try { services.recentSessions.record(user); } catch {}
    try { services.logger.info('app', `Microsoft session completed from second-instance callback for ${user.username}`); } catch {}
    try {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('auth:session-updated', { user });
    } catch {}
  }).catch(() => {});
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

app.on('window-all-closed', () => {
  app.quit();
});

app.on('before-quit', () => {
  try {
    if (services?.launch?.isRunning()) {
      services.launch.stop().catch(() => {});
    }
  } catch {}
});

app.on('will-quit', () => {
  try { cleanupIpc?.(); } catch {}
  try { services?.db?.close(); } catch {}
  try { services?.logger?.info('app', 'VibeLauncher stopped'); } catch {}
});

process.on('uncaughtException', (error) => {
  try { services?.logger?.error('app', 'Uncaught exception', error); } catch {}
});

process.on('unhandledRejection', (error) => {
  try { services?.logger?.error('app', 'Unhandled rejection', error); } catch {}
});

if (!fs.existsSync(path.join(__dirname, 'ui', 'index.html'))) {
  dialog.showErrorBox(`${APP_NAME}: файлы интерфейса не найдены`, 'ui/index.html отсутствует.');
}



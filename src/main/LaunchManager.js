'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { ensureDir, readJson, offlineUuid } = require('./Util');
const {
  WINDOWS_ENV,
  evaluateRules,
  flattenArguments,
  splitLegacyArguments,
  isNativeLibrary,
  normalLibraryDownload,
} = require('./MinecraftRules');
const { APP_NAME, APP_VERSION } = require('../shared/constants');
const { CLIENT_ID: MICROSOFT_CLIENT_ID } = require('./auth/MicrosoftAuthProvider');

function replacePlaceholders(value, vars) {
  return String(value).replace(/\$\{([^}]+)\}/g, (match, key) => (Object.prototype.hasOwnProperty.call(vars, key) ? String(vars[key]) : match));
}

function quoteForLog(value) {
  if (value === '') return '""';
  return /[\s"]/g.test(value) ? `"${value.replace(/"/g, '\\"')}"` : value;
}

function redactSecrets(value, secrets = []) {
  let text = String(value);
  for (const secret of secrets) {
    if (typeof secret === 'string' && secret.length > 0) text = text.split(secret).join('[REDACTED]');
  }
  return text;
}

function createSecretRedactor(secrets = []) {
  const protectedValues = secrets.filter((secret) => typeof secret === 'string' && secret.length > 0);
  const tailLength = Math.max(0, ...protectedValues.map((secret) => secret.length)) - 1;
  let pending = '';
  return (value, flush = false) => {
    const text = redactSecrets(pending + String(value), protectedValues);
    pending = '';
    if (flush || tailLength <= 0) return text;
    const safeLength = Math.max(0, text.length - tailLength);
    pending = text.slice(safeLength);
    return text.slice(0, safeLength);
  };
}


function compareVersions(a, b) {
  const aa = String(a).split(/[.-]/).map(x => Number(x) || 0);
  const bb = String(b).split(/[.-]/).map(x => Number(x) || 0);

  for (let i = 0; i < Math.max(aa.length, bb.length); i++) {
    const diff = (aa[i] || 0) - (bb[i] || 0);
    if (diff !== 0) return diff;
  }

  return 0;
}

function classpathFor(details, gameDir, paths) {
  const entries = [];
  const seen = new Set();
  const asmVersions = new Map();

  for (const lib of details.libraries || []) {
    if (!evaluateRules(lib.rules, WINDOWS_ENV)) continue;
    if (isNativeLibrary(lib, WINDOWS_ENV)) continue;

    const descriptor = normalLibraryDownload(lib);
    if (!descriptor?.path) continue;

    const relativePath = descriptor.path.replace(/\\/g, '/');
    const file = path.join(paths.librariesDir(gameDir), descriptor.path);

    // Обрабатываем библиотеки ASM отдельно.
    const parts = relativePath.split('/');
    const isAsm = parts.length >= 6 &&
      parts[0] === 'org' &&
      parts[1] === 'ow2' &&
      parts[2] === 'asm';

    if (isAsm) {
      const artifact = parts[3];
      const version = parts[4];
      const key = `org.ow2.asm:${artifact}`;

      const previous = asmVersions.get(key);

      if (!previous) {
        asmVersions.set(key, {
          version,
          index: entries.length
        });
        entries.push(file);
      } else if (compareVersions(version, previous.version) > 0) {
        entries[previous.index] = file;
        previous.version = version;
      }

      continue;
    }

    const key = file.toLowerCase();

    if (!seen.has(key)) {
      seen.add(key);
      entries.push(file);
    }
  }

  const client = paths.versionClientJar(details.id, gameDir);

  if (!seen.has(client.toLowerCase())) {
    entries.push(client);
  }

  return entries.join(';');
}

function assetInfo(details, gameDir, paths) {
  const indexId = details.assetIndex?.id || details.assets || 'legacy';
  let index = null;
  try {
    index = readJson(path.join(paths.assetIndexesDir(gameDir), `${indexId}.json`));
  } catch {}
  let gameAssetsDir = paths.assetsDir(gameDir);
  if (index?.map_to_resources || details.assets === 'pre-1.6') gameAssetsDir = paths.legacyResourcesDir(gameDir);
  else if (index?.virtual) gameAssetsDir = paths.virtualAssetsDir(indexId, gameDir);
  return {
    indexId,
    assetsRoot: paths.assetsDir(gameDir),
    gameAssetsDir,
    index,
  };
}

function buildArguments({ details, gameDir, instanceDir = null, paths, memoryMb, account, javaMajor, authlibInjector = null }) {
  const nativesDir = paths.nativesDir(details.id, gameDir);
  const gameDirectory = instanceDir || gameDir;
  const classpath = classpathFor(details, gameDir, paths);
  const asset = assetInfo(details, gameDir, paths);
  const username = account.username;
  const isMicrosoft = account.provider === 'microsoft';
  if (isMicrosoft && (!account.uuid || !/^[0-9a-f-]{32,36}$/i.test(account.uuid)
      || !account.accessToken || !/^\d{1,20}$/.test(String(account.xuid || '')))) {
    throw new Error('В аккаунте Microsoft отсутствуют действительные игровые данные. Выполните вход снова.');
  }
  const uuid = isMicrosoft ? account.uuid.replace(/-/g, '') : account.uuid || offlineUuid(username);
  const accessToken = account.accessToken || '0';
  const vars = {
    auth_player_name: username,
    version_name: details.id,
    game_directory: gameDirectory,
    assets_root: asset.assetsRoot,
    assets_index_name: asset.indexId,
    auth_uuid: uuid,
    auth_access_token: accessToken,
    auth_session: `token:${accessToken}:${uuid}`,
    user_type: isMicrosoft ? 'msa' : 'legacy',
    version_type: details.type || 'release',
    user_properties: '{}',
    clientid: isMicrosoft ? MICROSOFT_CLIENT_ID : 'vibelauncher',
    auth_xuid: isMicrosoft ? String(account.xuid) : '',
    natives_directory: nativesDir,
    launcher_name: APP_NAME,
    launcher_version: APP_VERSION,
    classpath,
    game_assets: asset.gameAssetsDir,
    resolution_width: '854',
    resolution_height: '480',
  };

  let jvmArgs = details.arguments?.jvm
    ? flattenArguments(details.arguments.jvm, WINDOWS_ENV)
    : ['-Djava.library.path=${natives_directory}', '-cp', '${classpath}'];
  const defaultUserJvm = details.arguments?.['default-user-jvm']
    ? flattenArguments(details.arguments['default-user-jvm'], WINDOWS_ENV).filter((arg) => !/^-Xm[sx]/i.test(arg))
    : [];
  if (defaultUserJvm.length) jvmArgs = [...defaultUserJvm, ...jvmArgs];
  if (!jvmArgs.some((arg) => arg.includes('${classpath}')) && !jvmArgs.includes('-cp') && !jvmArgs.includes('-classpath')) {
    jvmArgs.push('-cp', '${classpath}');
  }
  if (!jvmArgs.some((arg) => /^-Xmx/i.test(arg))) jvmArgs.unshift(`-Xmx${memoryMb}M`);
  if (!jvmArgs.some((arg) => /^-Xms/i.test(arg))) jvmArgs.unshift('-Xms512M');
  if (!jvmArgs.some((arg) => arg.startsWith('-Dminecraft.launcher.brand='))) jvmArgs.push(`-Dminecraft.launcher.brand=${APP_NAME}`);
  if (!jvmArgs.some((arg) => arg.startsWith('-Dminecraft.launcher.version='))) jvmArgs.push(`-Dminecraft.launcher.version=${APP_VERSION}`);
  if (javaMajor <= 8 && !jvmArgs.some((arg) => arg.startsWith('-Djava.library.path='))) {
    jvmArgs.push(`-Djava.library.path=${nativesDir}`);
  }
  if (authlibInjector) jvmArgs.unshift(`-javaagent:${authlibInjector}=ely.by`);
  jvmArgs = jvmArgs.map((arg) => replacePlaceholders(arg, vars));
  if (!jvmArgs.some((arg) => arg.startsWith('-Djna.tmpdir='))) {
    jvmArgs.push(`-Djna.tmpdir=${path.join(nativesDir, 'jna')}`);
  }
  // Modern manifests split native libraries into subdirectories. Give the JVM
  // every location explicitly; the final -Djava.library.path wins, so this is
  // also safe for legacy versions that keep all natives in one directory.
  const nativePaths = [
    nativesDir,
    path.join(nativesDir, 'java'),
    path.join(nativesDir, 'lwjgl'),
    path.join(nativesDir, 'jna'),
    path.join(nativesDir, 'netty'),
  ].join(';');
  jvmArgs.push(`-Djava.library.path=${nativePaths}`);

  let gameArgs = details.arguments?.game
    ? flattenArguments(details.arguments.game, WINDOWS_ENV)
    : splitLegacyArguments(details.minecraftArguments);
  gameArgs = gameArgs.map((arg) => replacePlaceholders(arg, vars));

  return { jvmArgs, gameArgs, mainClass: details.mainClass, classpath, nativesDir, asset, uuid, accessToken, gameDirectory };
}

class LaunchManager {
  constructor({ paths, versionManager, installManager, javaManager, http, logger, loaderManager, skinMod, buildManager }) {
    this.paths = paths;
    this.versionManager = versionManager;
    this.installManager = installManager;
    this.javaManager = javaManager;
    this.http = http;
    this.logger = logger;
    this.loaderManager = loaderManager;
    this.skinMod = skinMod;
    this.buildManager = buildManager;
    this.running = null;
    this.onLog = null;
    this.onExit = null;
    this.authlibPromise = null;
  }

  async ensureAuthlibInjector(onProgress) {
    const destination = this.paths.authlibInjectorFile();
    if (fs.existsSync(destination) && fs.statSync(destination).size > 1024) return destination;
    if (this.authlibPromise) return this.authlibPromise;
    this.authlibPromise = (async () => {
      ensureDir(path.dirname(destination));
      onProgress?.({ stage: 'elyby', message: 'Загрузка authlib-injector для Ely.by…', percent: 2 });
      let downloadUrl = 'https://github.com/yushijinhun/authlib-injector/releases/download/v1.2.8/authlib-injector-1.2.8.jar';
      try {
        const release = await this.http.fetchJson(
          'https://api.github.com/repos/yushijinhun/authlib-injector/releases/latest',
          { headers: { Accept: 'application/vnd.github+json' }, timeoutMs: 20000 },
        );
        const asset = (release.assets || []).find((item) => /^authlib-injector-.*\.jar$/i.test(item.name || ''));
        if (asset?.browser_download_url) downloadUrl = asset.browser_download_url;
      } catch (error) {
        this.logger?.warn('elyby', `GitHub release lookup failed, using fixed authlib-injector URL: ${error.message}`);
      }
      try { fs.rmSync(destination, { force: true }); } catch {}
      await this.http.download(downloadUrl, destination, {
        onChunk: (chunk, received, expected) => {
          const ratio = expected > 0 ? Math.min(1, received / expected) : 0;
          onProgress?.({
            stage: 'elyby',
            message: `authlib-injector: ${(received / 1024 / 1024).toFixed(1)} МБ`,
            percent: 2 + Math.round(ratio * 8),
          });
        },
      });
      if (!fs.existsSync(destination) || fs.statSync(destination).size < 1024) {
        throw new Error('authlib-injector скачан некорректно.');
      }
      this.logger?.info('elyby', `Downloaded authlib-injector to ${destination}`);
      return destination;
    })().finally(() => { this.authlibPromise = null; });
    return this.authlibPromise;
  }

  isRunning() {
    return Boolean(this.running);
  }

  async launch({ versionId, gameDir, settings, account, onLog, onExit, onProgress }) {
    if (this.running) throw new Error('Minecraft уже запущен. Сначала закройте игру или нажмите «Остановить».');
    if (!account) throw new Error('Сначала войдите в аккаунт VibeLauncher или Ely.by.');
    const build = this.buildManager?.resolve(versionId, gameDir) || null;
    const targetVersionId = build?.baseVersion || versionId;
    const baseDetails = await this.versionManager.getDetails(targetVersionId, { gameDir });
    const fabric = this.loaderManager?.getFabric(versionId, gameDir);
    const forge = !fabric ? this.loaderManager?.getForge(versionId, gameDir) : null;
    const loader = fabric || forge;
    const details = loader ? this.loaderManager.mergeDetails(baseDetails, loader.profile) : baseDetails;
    const status = this.installManager.getStatus(targetVersionId, gameDir);
    if (status.state !== 'installed') {
      throw new Error(`Версия ${targetVersionId} не установлена или повреждена. Нажмите «Установить».`);
    }
    const requiredMajor = this.versionManager.javaMajor(details);
    onProgress?.({ stage: 'java', message: `Поиск Java ${requiredMajor}+...`, percent: 0 });
    const java = await this.javaManager.resolve({ requiredMajor, settings });
    const authlibInjector = account.provider === 'elyby' ? await this.ensureAuthlibInjector(onProgress) : null;
    const instanceDir = this.paths.ensureInstance(versionId, gameDir);
    const built = buildArguments({
      details,
      gameDir,
      instanceDir,
      paths: this.paths,
      memoryMb: settings.memoryMb,
      account: account.provider === 'microsoft'
        ? account
        : { ...account, uuid: account.uuid || offlineUuid(account.username) },
      javaMajor: java.major,
      authlibInjector,
    });

    ensureDir(built.nativesDir);
    ensureDir(path.join(built.nativesDir, 'jna'));
    ensureDir(path.join(built.nativesDir, 'tmp'));
    const logFile = this.paths.gameLogFile(versionId);
    ensureDir(path.dirname(logFile));
    const logStream = fs.createWriteStream(logFile, { flags: 'a', encoding: 'utf8' });
    const secrets = [account.accessToken, built.accessToken];
    const redactChunk = createSecretRedactor(secrets);
    const writeLog = (text) => {
      const line = redactChunk(text);
      if (!line) return;
      logStream.write(line);
      try { onLog?.({ text: line, logFile }); } catch {}
    };
    const timestamp = new Date().toISOString();
    writeLog(`[${timestamp}] VibeLauncher ${APP_VERSION}\n`);
    writeLog(`[VibeLauncher] Version: ${versionId} (${details.type})\n`);
    const accountLabel = account.provider === 'microsoft'
      ? 'Microsoft account'
      : authlibInjector ? 'Ely.by account, authlib-injector' : 'local VibeLauncher account, offline session';
    if (fabric) writeLog(`[VibeLauncher] Loader: Fabric ${fabric.loaderVersion}\n`);
    if (forge) writeLog(`[VibeLauncher] Loader: Forge ${forge.loaderVersion}\n`);
    try {
      const applied = this.skinMod?.ensureApplied({ versionId, gameDir, username: account.username });
      if (applied) writeLog(`[VibeLauncher] Local skin: ${applied.localPath}\n`);
    } catch (error) {
      this.logger?.warn('skins', `Could not apply local skin before launch: ${error.message}`);
    }
    writeLog(`[VibeLauncher] Account: ${account.username} (${accountLabel})\n`);
    writeLog(`[VibeLauncher] Java: ${java.version} (${java.path})\n`);
    writeLog(`[VibeLauncher] Game directory: ${built.gameDirectory}\n`);
    writeLog(`[VibeLauncher] Memory: ${settings.memoryMb} MB\n`);
    const commandLine = [java.path, ...built.jvmArgs, built.mainClass, ...built.gameArgs].map(quoteForLog).join(' ');
    writeLog(`[VibeLauncher] Command: ${commandLine}\n\n`);

    const args = [...built.jvmArgs, built.mainClass, ...built.gameArgs];
    this.logger.info('launch', `Launching ${versionId} with Java ${java.major} (${java.path})`);
    this.logger.info('launch', `Game log: ${logFile}`);

    let child;
    try {
      child = spawn(java.path, args, {
        cwd: built.gameDirectory,
        env: { ...process.env },
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (error) {
      const remainder = redactChunk('', true);
      if (remainder) logStream.write(remainder);
      logStream.end();
      this.logger.error('launch', 'Failed to spawn Java', error);
      throw error;
    }

    await new Promise((resolve, reject) => {
      const onSpawn = () => {
        child.off('error', onError);
        resolve();
      };
      const onError = (error) => {
        child.off('spawn', onSpawn);
        reject(error);
      };
      child.once('spawn', onSpawn);
      child.once('error', onError);
    }).catch((error) => {
      writeLog(`[VibeLauncher] Java failed to start: ${error.message}\n`);
      const remainder = redactChunk('', true);
      if (remainder) logStream.write(remainder);
      logStream.end();
      throw new Error(`Не удалось запустить Java: ${error.message}`);
    });

    const startedAt = Date.now();
    const pipe = (stream, name) => {
      stream.setEncoding('utf8');
      stream.on('data', (chunk) => {
        writeLog(chunk);
      });
      stream.on('error', (error) => writeLog(`[VibeLauncher] ${name} stream error: ${error.message}\n`));
    };
    pipe(child.stdout, 'stdout');
    pipe(child.stderr, 'stderr');

    const running = {
      versionId,
      pid: child.pid,
      logFile,
      startedAt,
      child,
      logStream,
      stopping: false,
    };
    this.running = running;
    onProgress?.({ stage: 'running', message: `Minecraft ${versionId} запущен (PID ${child.pid})`, percent: 100 });

    child.once('exit', (code, signal) => {
      const duration = Math.round((Date.now() - startedAt) / 1000);
      writeLog(`\n[${new Date().toISOString()}] [VibeLauncher] Minecraft exited with code ${code}${signal ? ` signal ${signal}` : ''} after ${duration}s\n`);
      const remainder = redactChunk('', true);
      if (remainder) {
        logStream.write(remainder);
        try { onLog?.({ text: remainder, logFile }); } catch {}
      }
      logStream.end();
      if (code !== 0 && code !== null && !running.stopping) {
        this.logger.error('launch', `Minecraft ${versionId} exited with code ${code}. See ${logFile}`);
      } else {
        this.logger.info('launch', `Minecraft ${versionId} exited with code ${code} after ${duration}s`);
      }
      this.running = null;
      try { onExit?.({ code, signal, duration, logFile, versionId }); } catch {}
    });

    return {
      ok: true,
      pid: child.pid,
      logFile,
      java: { path: java.path, major: java.major, version: java.version, source: java.source },
      versionId,
    };
  }

  async stop() {
    if (!this.running) return { ok: false, message: 'Minecraft не запущен.' };
    const running = this.running;
    running.stopping = true;
    this.logger.warn('launch', `Stopping Minecraft ${running.versionId} (PID ${running.pid})`);
    await new Promise((resolve) => {
      spawn('taskkill', ['/PID', String(running.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' })
        .once('exit', resolve)
        .once('error', resolve);
    });
    try { running.child.kill(); } catch {}
    return { ok: true };
  }
}

module.exports = { LaunchManager, buildArguments, classpathFor, assetInfo, quoteForLog, redactSecrets, createSecretRedactor };

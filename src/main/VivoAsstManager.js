'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { ensureDir, sleep } = require('./Util');
const { USER_AGENT } = require('../shared/constants');
const {
  MODEL,
  RUNTIME_META,
  MAX_LIST_ITEMS,
  parseModList,
  clampCount,
  buildDescriptionPrompt,
  parsePlan,
  fallbackQueries,
  pickBestHit,
  cleanBuildName,
  detectInputMode,
  buildChatPrompt,
  cleanChatReply,
} = require('./VivoPlanner');

const CHAT_LOG_BUDGET = 2200;
const CHAT_MAX_TOKENS = 220;
const CHAT_CONTEXT_SIZE = 3072;
const CHAT_TIMEOUT_MS = 150000;

// llama.cpp CPU inference scales poorly with very low thread counts and can
// lose performance when it oversubscribes every core. Leave two cores for the
// OS/UI and cap around 14 threads; allow an explicit override for diagnostics.
function resolveVivoThreads(cpus = os.cpus()?.length || 4) {
  const override = Number(process.env.VIBE_VIVO_THREADS);
  if (Number.isFinite(override) && override >= 1 && override <= 64) return Math.floor(override);
  const total = Math.max(1, Number(cpus) || 4);
  if (total <= 4) return total;
  return Math.min(14, total - 2);
}

function buildVivoRunArgs({
  modelFile,
  prompt,
  maxTokens,
  contextSize,
  threads,
  temperature,
  topP,
  seed,
  schema,
}) {
  const args = [
    '-m', modelFile,
    '-p', prompt,
    '-n', String(maxTokens),
    '-c', String(contextSize),
    '-t', String(threads),
    '--temp', String(temperature),
    '--top-p', String(topP),
    '--seed', String(seed),
    '--no-display-prompt',
    '--simple-io',
    '-no-cnv',
    '--no-warmup',
  ];
  if (schema) args.push('-j', schema);
  return args;
}
const PLAN_SCHEMA = JSON.stringify({
  type: 'object',
  properties: {
    name: { type: 'string' },
    mods: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 12 },
    queries: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 8 },
  },
  required: ['name', 'mods', 'queries'],
  additionalProperties: false,
});

function dedupeTerms(values, limit = 32) {
  const result = [];
  const seen = new Set();
  for (const value of values) {
    const text = String(value || '').replace(/\s+/g, ' ').trim();
    const key = text.toLowerCase();
    if (!text || key.length < 2 || seen.has(key)) continue;
    seen.add(key);
    result.push(text);
    if (result.length >= limit) break;
  }
  return result;
}

function readFileTail(file, maxBytes) {
  try {
    const stat = fs.statSync(file);
    if (!stat.isFile() || stat.size <= 0) return '';
    const length = Math.min(stat.size, Math.max(256, maxBytes));
    const start = stat.size - length;
    const buffer = Buffer.alloc(length);
    const fd = fs.openSync(file, 'r');
    try {
      fs.readSync(fd, buffer, 0, length, start);
    } finally {
      fs.closeSync(fd);
    }
    let text = buffer.toString('utf8');
    // If we cut into the middle of a file, drop the first partial line.
    if (start > 0) text = text.replace(/^[^\n]*\n?/, '');
    return text.trim();
  } catch {
    return '';
  }
}

class VivoAsstManager {
  constructor({
    paths,
    logger,
    http,
    appRoot,
    modrinth,
    buildManager,
    loaders,
    installManager,
    versionManager,
    settings,
    runner = null,
    runtimeDir = null,
    modelsDir = null,
    modelUrls = null,
    modelSize = null,
  }) {
    this.paths = paths;
    this.logger = logger;
    this.http = http;
    this.modrinth = modrinth;
    this.buildManager = buildManager;
    this.loaders = loaders;
    this.installManager = installManager;
    this.versionManager = versionManager;
    this.settings = settings;
    this.runner = runner;
    this.runtimeDir = runtimeDir || path.join(appRoot || path.join(__dirname, '..', '..'), 'vendor', 'vivoasst', 'llama');
    this.modelsDir = modelsDir || path.join(paths.dataRoot, 'vivoasst', 'models');
    this.modelFile = path.join(this.modelsDir, MODEL.filename);
    const expectedSize = Number(modelSize);
    this.modelSize = Number.isFinite(expectedSize) && expectedSize > 0 ? Math.round(expectedSize) : MODEL.size;
    this.modelUrls = Array.isArray(modelUrls) && modelUrls.length ? modelUrls : MODEL.urls;
    this.downloadTask = null;
    this.downloadState = null;
  }

  runtimeAvailable() {
    return fs.existsSync(path.join(this.runtimeDir, 'llama-completion.exe'));
  }

  modelInstalled() {
    try {
      const stat = fs.statSync(this.modelFile);
      return stat.isFile() && stat.size === this.modelSize;
    } catch {
      return false;
    }
  }

  status() {
    const runtimeAvailable = this.runtimeAvailable();
    const installed = this.modelInstalled();
    let received = 0;
    try {
      const part = `${this.modelFile}.part`;
      if (fs.existsSync(part)) received = fs.statSync(part).size;
    } catch {}
    if (this.downloadState) received = this.downloadState.received;
    return {
      ready: runtimeAvailable && installed,
      runtimeAvailable,
      runtime: {
        name: RUNTIME_META.name,
        version: RUNTIME_META.version,
        license: RUNTIME_META.license,
      },
      model: {
        name: MODEL.name,
        filename: MODEL.filename,
        size: this.modelSize,
        license: MODEL.license,
        quantization: MODEL.quantization,
        parameters: MODEL.parameters,
        installed,
        received: installed ? this.modelSize : received,
      },
      downloading: Boolean(this.downloadTask),
      download: this.downloadState ? { ...this.downloadState } : null,
    };
  }

  emitDownload(onProgress, received, total, forced = false) {
    const now = Date.now();
    const safeTotal = Number(total) || this.modelSize;
    const value = Math.max(0, Math.min(safeTotal, Number(received) || 0));
    const percent = safeTotal > 0 ? Math.round((value / safeTotal) * 1000) / 10 : 0;
    this.downloadState = {
      received: value,
      total: safeTotal,
      percent,
      message: `Скачиваем VivoAsst: ${percent.toFixed(1)}%`,
    };
    if (!forced && this._lastProgressAt && now - this._lastProgressAt < 400) return;
    // Forced milestones (start/done) don't suppress the first byte-progress event.
    this._lastProgressAt = forced ? 0 : now;
    try {
      onProgress?.({
        type: 'model-download',
        stage: 'download',
        message: this.downloadState.message,
        received: value,
        total: safeTotal,
        percent,
      });
    } catch {}
  }

  async downloadModel(onProgress) {
    if (this.modelInstalled()) {
      const status = this.status();
      try { onProgress?.({ type: 'model-download', stage: 'done', message: 'Модель VivoAsst уже скачана', percent: 100, received: this.modelSize, total: this.modelSize }); } catch {}
      return status;
    }
    if (this.downloadTask) return this.downloadTask;
    // Keep the shared task pending until cleanup has cleared downloadState;
    // otherwise the status snapshot returned to callers still says "downloading".
    this.downloadTask = this._downloadModel(onProgress).finally(() => {
      this.downloadTask = null;
      this.downloadState = null;
      this._lastProgressAt = 0;
    });
    return this.downloadTask.then(() => this.status());
  }

  async _downloadModel(onProgress) {
    ensureDir(this.modelsDir);
    const part = `${this.modelFile}.part`;
    let lastError = null;
    for (const url of this.modelUrls) {
      try {
        let existing = 0;
        try { existing = fs.statSync(part).size; } catch {}
        if (existing > this.modelSize) {
          try { fs.rmSync(part, { force: true }); } catch {}
          existing = 0;
        }
        this.emitDownload(onProgress, existing, this.modelSize, true);
        await this.http.download(url, part, {
          size: this.modelSize,
          retries: 3,
          onChunk: (_length, received, expected) => this.emitDownload(onProgress, received, expected || this.modelSize),
        });
        const stat = fs.statSync(part);
        if (stat.size !== this.modelSize) {
          // The server returned a complete response of the wrong size; the
          // partial file cannot be resumed, so drop it and try the next URL.
          try { fs.rmSync(part, { force: true }); } catch {}
          const error = new Error(`Неполный файл модели: ${stat.size} из ${this.modelSize} байт`);
          error.code = 'MODEL_INCOMPLETE';
          throw error;
        }
        fs.rmSync(this.modelFile, { force: true });
        fs.renameSync(part, this.modelFile);
        this.logger?.info('vivoasst', `Model ${MODEL.filename} downloaded (${stat.size} bytes)`);
        this.emitDownload(onProgress, this.modelSize, this.modelSize, true);
        try {
          onProgress?.({
            type: 'model-download',
            stage: 'done',
            message: 'VivoAsst готов к работе',
            received: this.modelSize,
            total: this.modelSize,
            percent: 100,
          });
        } catch {}
        return this.status();
      } catch (error) {
        lastError = error;
        this.logger?.warn('vivoasst', `Model download failed from ${new URL(url).host}: ${error.message}`);
      }
    }
    // Keep a valid partial file after a transient network error so the next
    // click (or the next launcher start) can resume with HTTP Range instead of
    // downloading a gigabyte from zero. Wrong-content parts were already
    // dropped above / by HttpClient.
    throw new Error(`Не удалось скачать модель VivoAsst${lastError?.message ? `: ${lastError.message}` : ''}. Проверьте интернет и попробуйте ещё раз.`);
  }

  requireReady() {
    if (this.runner) return;
    if (!this.runtimeAvailable()) {
      throw new Error('Компонент запуска VivoAsst (llama.cpp) не найден. Переустановите VibeLauncher.');
    }
    if (!this.modelInstalled()) {
      throw new Error('Модель VivoAsst не установлена. Скачайте её в разделе VivoAsst.');
    }
  }

  async runModel(prompt, {
    schema = PLAN_SCHEMA,
    maxTokens = 320,
    temperature = 0.15,
    topP = 0.9,
    seed = 42,
    timeoutMs = 180000,
    contextSize = 4096,
    onPartial,
  } = {}) {
    if (this.runner) return this.runner(prompt, { schema });
    if (!this.runtimeAvailable()) {
      throw new Error('Компонент запуска VivoAsst (llama.cpp) не найден. Переустановите VibeLauncher.');
    }
    if (!this.modelInstalled()) {
      throw new Error('Модель VivoAsst не установлена. Скачайте её в разделе VivoAsst.');
    }
    const threads = resolveVivoThreads();
    const args = buildVivoRunArgs({
      modelFile: this.modelFile,
      prompt,
      maxTokens,
      contextSize,
      threads,
      temperature,
      topP,
      seed,
      schema,
    });
    const executable = path.join(this.runtimeDir, 'llama-completion.exe');
    return new Promise((resolve, reject) => {
      let stdout = '';
      let stderr = '';
      let settled = false;
      let timedOut = false;
      const child = spawn(executable, args, {
        windowsHide: true,
        env: { ...process.env, USER_AGENT },
      });
      const finish = (callback, value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        callback(value);
      };
      const timer = setTimeout(() => {
        timedOut = true;
        try { child.kill(); } catch {}
      }, timeoutMs);
      const lastDetail = () => {
        const text = String(stderr || '').trim().split(/\r?\n/).filter(Boolean).slice(-1)[0];
        return text || 'неизвестная ошибка';
      };
      child.stdout?.setEncoding('utf8');
      child.stderr?.setEncoding('utf8');
      let lastPartialAt = 0;
      let lastPartial = '';
      child.stdout?.on('data', (chunk) => {
        stdout += chunk;
        if (typeof onPartial !== 'function') return;
        const now = Date.now();
        if (now - lastPartialAt < 90) return;
        lastPartialAt = now;
        const partial = cleanChatReply(stdout);
        if (!partial || partial === lastPartial) return;
        lastPartial = partial;
        try { onPartial(partial); } catch {}
      });
      child.stderr?.on('data', (chunk) => {
        stderr += chunk;
        if (stderr.length > 16000) stderr = stderr.slice(-8000);
      });
      child.on('error', (error) => {
        finish(reject, new Error(`VivoAsst не смог запустить модель: ${error.message}`));
      });
      child.on('close', (code) => {
        if (timedOut) {
          finish(reject, new Error(`VivoAsst не успел ответить за ${Math.round(timeoutMs / 1000)} с. Попробуйте ещё раз или отключите логи.`));
          return;
        }
        if (code !== 0 && !stdout.trim()) {
          finish(reject, new Error(`VivoAsst не смог запустить модель: ${lastDetail()}`));
          return;
        }
        finish(resolve, stdout);
      });
    });
  }

  async plan({ mode: rawMode = 'auto', input = '', gameVersion = '', loader = 'fabric', count = 8, onProgress } = {}) {
    const text = String(input || '').trim();
    if (!text) throw new Error('Опишите сборку или вставьте список модов.');
    const mode = rawMode === 'list' || rawMode === 'description' ? rawMode : detectInputMode(text);
    if (mode === 'list') {
      const mods = parseModList(text);
      if (!mods.length) throw new Error('Не удалось разобрать список модов. Укажите по одному моду в строке или через запятую.');
      return { mode, name: '', mods, queries: [], valid: true };
    }
    if (!this.runner && !this.status().ready) {
      const status = this.status();
      if (!status.runtimeAvailable) throw new Error('Компонент VivoAsst (llama.cpp) не найден. Переустановите VibeLauncher.');
      throw new Error('Модель VivoAsst не установлена. Скачайте её в разделе VivoAsst.');
    }
    const limit = clampCount(count);
    onProgress?.({ type: 'plan', stage: 'generating', message: 'VivoAsst продумывает сборку…', percent: 2 });
    const prompt = buildDescriptionPrompt({
      description: text,
      gameVersion,
      loader,
      count: limit,
    });
    let plan = { name: '', mods: [], queries: [], valid: false };
    try {
      const raw = await this.runModel(prompt);
      plan = parsePlan(raw);
      if (!plan.valid) {
        this.logger?.warn('vivoasst', `Model returned no usable plan: ${String(raw || '').slice(0, 200)}`);
      }
    } catch (error) {
      this.logger?.warn('vivoasst', `Model failed: ${error.message}`);
      throw error;
    }
    if (!plan.valid) {
      plan = { name: '', mods: [], queries: fallbackQueries(text), valid: true };
    }
    plan.name = cleanBuildName(plan.name, 'Сборка VivoAsst');
    plan.mode = mode;
    return plan;
  }

  gameDirectory() {
    return this.settings?.getGameDir?.()
      || this.settings?.get?.()?.gameDir
      || this.paths?.defaultGameDir
      || '';
  }

  collectLogContext({ instanceId = '', maxChars = CHAT_LOG_BUDGET } = {}) {
    const sections = [];
    let budget = Math.max(1000, Number(maxChars) || CHAT_LOG_BUDGET);
    const launcherLog = typeof this.paths?.logFile === 'function' ? this.paths.logFile() : '';
    if (launcherLog) {
      const text = readFileTail(launcherLog, Math.min(Math.floor(budget * 0.6), 1400));
      if (text) {
        sections.push(`=== Лог лаунчера (launcher.log) ===\n${text}`);
        budget -= text.length;
      }
    }
    if (budget > 500) {
      const gameDir = this.gameDirectory();
      const reports = [];
      try {
        const id = String(instanceId || '').trim();
        if (id && gameDir && typeof this.paths?.instanceDir === 'function') {
          const instanceDir = this.paths.instanceDir(id, gameDir);
          for (const sub of ['crash-reports', 'logs']) {
            const dir = path.join(instanceDir, sub);
            let names = [];
            try { names = fs.readdirSync(dir); } catch { continue; }
            for (const name of names) {
              if (!/\.(txt|log)$/i.test(name)) continue;
              try {
                const file = path.join(dir, name);
                const stat = fs.statSync(file);
                if (stat.isFile() && stat.size > 0) reports.push({ file, mtime: stat.mtimeMs, kind: sub === 'crash-reports' ? 'Краш-репорт' : 'Лог игры' });
              } catch {}
            }
          }
        }
        if (gameDir) {
          const dir = path.join(gameDir, 'crash-reports');
          try {
            for (const name of fs.readdirSync(dir)) {
              if (!/\.txt$/i.test(name)) continue;
              const file = path.join(dir, name);
              const stat = fs.statSync(file);
              if (stat.isFile() && stat.size > 0) reports.push({ file, mtime: stat.mtimeMs, kind: 'Краш-репорт' });
            }
          } catch {}
        }
      } catch {}
      reports.sort((a, b) => b.mtime - a.mtime);
      const picked = [];
      const seen = new Set();
      for (const report of reports) {
        const key = path.resolve(report.file).toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        const text = readFileTail(report.file, Math.min(budget - 100, 3000));
        if (!text) continue;
        sections.push(`=== ${report.kind}: ${path.basename(report.file)} ===\n${text}`);
        budget -= text.length;
        picked.push(path.basename(report.file));
        if (budget <= 500 || picked.length >= 2) break;
      }
    }
    return sections.join('\n\n').slice(-Math.max(1000, Number(maxChars) || 7000));
  }

  describeGameContext(instanceId = '') {
    const parts = [];
    try {
      const list = this.versionManager?.list?.();
      if (list?.latest?.release) parts.push(`последний релиз Minecraft в манифесте Mojang: ${list.latest.release}`);
    } catch {}
    try {
      const gameDir = this.gameDirectory();
      if (gameDir && typeof this.installManager?.listInstalled === 'function') {
        const installed = this.installManager.listInstalled(gameDir);
        if (Array.isArray(installed) && installed.length) parts.push(`установленные версии: ${installed.slice(0, 6).join(', ')}`);
      }
      if (gameDir && typeof this.buildManager?.list === 'function') {
        const builds = this.buildManager.list(gameDir).slice(0, 5)
          .map((build) => `${build.name || build.id} (Minecraft ${build.baseVersion}, ${build.loader || 'vanilla'})`);
        if (builds.length) parts.push(`сборки: ${builds.join('; ')}`);
      }
      if (instanceId) parts.push(`выбранная версия или сборка: ${instanceId}`);
    } catch {}
    return parts.join('; ');
  }

  async chat({ message, history = [], includeLogs = true, instanceId = '' } = {}, onProgress) {
    const text = String(message || '').replace(/\r/g, '').trim().slice(0, 1600);
    if (!text) throw new Error('Напишите сообщение для Виво.');
    this.requireReady();
    let logContext = '';
    if (includeLogs !== false) {
      try {
        logContext = this.collectLogContext({ instanceId });
      } catch (error) {
        this.logger?.warn('vivoasst', `Could not collect logs for chat: ${error.message}`);
      }
    }
    const gameContext = this.describeGameContext(instanceId);
    const emitChat = (payload) => {
      try { onProgress?.({ type: 'chat', ...payload }); } catch {}
    };
    emitChat({ stage: 'thinking', message: 'Виво думает над ответом…', percent: 20 });
    const prompt = buildChatPrompt({ message: text, history, logContext, gameContext });
    let elapsed = 0;
    let hasPartial = false;
    const heartbeat = setInterval(() => {
      if (hasPartial) return;
      elapsed += 4;
      emitChat({ stage: 'thinking', message: `Виво думает над ответом… ${elapsed} с`, percent: 30 });
    }, 4000);
    heartbeat.unref?.();
    let lastPartial = '';
    let raw = '';
    try {
      raw = await this.runModel(prompt, {
        schema: null,
        maxTokens: CHAT_MAX_TOKENS,
        temperature: 0.45,
        topP: 0.9,
        seed: -1,
        timeoutMs: CHAT_TIMEOUT_MS,
        contextSize: CHAT_CONTEXT_SIZE,
        onPartial: (partial) => {
          if (!partial || partial === lastPartial) return;
          lastPartial = partial;
          hasPartial = true;
          emitChat({ stage: 'streaming', message: 'Виво отвечает…', partial, percent: 65 });
        },
      });
    } finally {
      clearInterval(heartbeat);
    }
    const reply = cleanChatReply(raw);
    if (!reply) throw new Error('VivoAsst не смог сформулировать ответ. Попробуйте ещё раз.');
    emitChat({ stage: 'done', message: 'Ответ готов', percent: 100 });
    return { reply, logsIncluded: Boolean(logContext), model: MODEL.name };
  }

  async resolveMods({ mode, terms, gameVersion, loader, limit, onProgress }) {
    const selected = [];
    const skipped = [];
    const seenProjects = new Set();
    const seenTerms = new Set();
    const queries = dedupeTerms(terms);
    let index = 0;
    for (const query of queries) {
      if (selected.length >= limit) break;
      const key = query.toLowerCase();
      if (seenTerms.has(key)) continue;
      seenTerms.add(key);
      index += 1;
      const percent = 8 + Math.min(25, Math.round((index / Math.max(1, queries.length)) * 25));
      onProgress?.({ type: 'search', stage: 'search', message: `Ищем на Modrinth: ${query}`, percent, query });
      let hits = [];
      try {
        const result = await this.modrinth.search({
          query,
          type: 'mods',
          gameVersion,
          loaders: [loader],
          limit: 6,
        });
        hits = Array.isArray(result?.hits) ? result.hits : [];
      } catch (error) {
        skipped.push({ query, title: query, reason: error.message });
        continue;
      }
      const hit = pickBestHit(hits, query, { strict: mode === 'list' });
      if (!hit) {
        skipped.push({ query, title: query, reason: 'Не найдено на Modrinth' });
        continue;
      }
      if (seenProjects.has(hit.id)) continue;
      seenProjects.add(hit.id);
      selected.push({
        projectId: hit.id,
        slug: hit.slug || '',
        title: hit.title || query,
        iconUrl: hit.iconUrl || null,
        query,
      });
    }
    return { selected, skipped };
  }

  async build(payload = {}, onProgress) {
    const emit = (stage, message, percent, extra = {}) => {
      try {
        onProgress?.({
          type: 'build',
          stage,
          message,
          percent: Math.max(0, Math.min(100, Math.round(Number(percent) || 0))),
          ...extra,
        });
      } catch {}
    };

    const input = String(payload.input || '').trim();
    if (!input) throw new Error('Опишите сборку или вставьте список модов.');
    const mode = payload.mode === 'list' || payload.mode === 'description'
      ? payload.mode
      : detectInputMode(input);
    const versionId = String(payload.versionId || '');
    if (!versionId) throw new Error('Сначала выберите установленную версию Minecraft или сборку.');
    const gameDir = this.gameDirectory();
    const selectedBuild = this.buildManager?.resolve(versionId, gameDir) || null;
    const baseVersion = selectedBuild?.baseVersion || versionId;
    const baseStatus = this.installManager?.getStatus?.(baseVersion, gameDir);
    if (baseStatus?.state !== 'installed') {
      throw new Error(`Сначала установите Minecraft ${baseVersion} в каталоге версий.`);
    }
    let loader = selectedBuild && ['fabric', 'forge'].includes(selectedBuild.loader)
      ? selectedBuild.loader
      : String(payload.loader || 'fabric').toLowerCase();
    if (!['fabric', 'forge'].includes(loader)) loader = 'fabric';

    emit('planning', mode === 'description' ? 'VivoAsst изучает описание…' : 'Разбираем список модов…', 2);
    const plan = await this.plan({
      mode,
      input,
      gameVersion: baseVersion,
      loader,
      count: payload.count,
      onProgress: (data) => emit(data.stage || 'planning', data.message || 'Планируем сборку…', data.percent || 3),
    });

    const limit = mode === 'list' ? MAX_LIST_ITEMS : clampCount(payload.count);
    const terms = mode === 'list'
      ? plan.mods
      : [...plan.mods, ...fallbackQueries(input), ...plan.queries];
    const { selected, skipped } = await this.resolveMods({
      mode,
      terms,
      gameVersion: baseVersion,
      loader,
      limit,
      onProgress: (data) => emit(data.stage || 'search', data.message || 'Ищем моды…', data.percent || 10),
    });
    if (!selected.length) {
      const detail = skipped.slice(0, 3).map((item) => `${item.query}: ${item.reason}`).join('; ');
      throw new Error(`Не удалось подобрать моды на Modrinth для Minecraft ${baseVersion} (${loader}).${detail ? ` ${detail}` : ''}`);
    }

    const fallbackName = mode === 'description' ? 'Сборка VivoAsst' : 'Моды VivoAsst';
    const name = cleanBuildName(plan.name || fallbackName, fallbackName);
    const allocated = this.buildManager.allocate(name, gameDir);
    const buildId = allocated.id;
    const build = {
      format: 1,
      id: buildId,
      name,
      baseVersion,
      loader,
      loaderVersion: null,
      source: 'vivoasst',
      description: mode === 'description' ? input.slice(0, 600) : '',
      createdAt: new Date().toISOString(),
    };
    let saved = false;
    let loaderVersion = null;

    try {
      this.buildManager.save(build, gameDir);
      saved = true;
      emit('loader', `Готовим ${loader === 'forge' ? 'Forge' : 'Fabric'} для новой сборки…`, 34, { buildId });
      const progressLoader = (data) => emit(
        data?.stage || 'loader',
        data?.message || `Устанавливаем ${loader}…`,
        35 + Math.round((Number(data?.percent) || 0) * 0.08),
        { buildId },
      );
      if (loader === 'fabric') {
        const result = await this.loaders.installFabric(buildId, gameDir, progressLoader);
        loaderVersion = result?.loaderVersion || null;
      } else {
        const result = await this.loaders.installForge({
          versionId: buildId,
          gameDir,
          settings: this.settings?.get?.() || {},
          onProgress: progressLoader,
        });
        loaderVersion = result?.loaderVersion || null;
      }

      const installed = [];
      let modsDone = 0;
      for (const item of selected) {
        const percent = 43 + Math.round((modsDone / Math.max(1, selected.length)) * 55);
        emit('mods', `Устанавливаем ${item.title}${modsDone + 1}/${selected.length}…`, percent, {
          buildId,
          query: item.query,
          mod: item.title,
          index: modsDone,
          total: selected.length,
        });
        try {
          const result = await this.modrinth.install({
            projectId: item.projectId,
            versionId: buildId,
            target: 'mods',
            gameVersion: baseVersion,
            gameDir,
            loaders: [loader],
          });
          const entries = Array.isArray(result?.installed) && result.installed.length
            ? result.installed
            : [{ projectId: item.projectId, title: item.title, filename: result?.filename || '', version: result?.version || '' }];
          for (const entry of entries) {
            if (!entry?.filename && !entry?.projectId) continue;
            if (installed.some((mod) => mod.filename && mod.filename === entry.filename)) continue;
            installed.push({
              projectId: entry.projectId || item.projectId,
              title: entry.title || item.title,
              filename: entry.filename || '',
              version: entry.version || '',
            });
          }
        } catch (error) {
          skipped.push({ query: item.query, title: item.title, reason: error.message });
          this.logger?.warn('vivoasst', `Could not install ${item.title} into ${buildId}: ${error.message}`);
        }
        modsDone += 1;
      }
      if (!installed.length) {
        const reason = skipped.slice(-2).map((item) => `${item.title}: ${item.reason}`).join('; ');
        throw new Error(`Не удалось установить ни один мод.${reason ? ` ${reason}` : ''}`);
      }

      const savedBuild = this.buildManager.save({
        ...build,
        loaderVersion,
        mods: installed.map(({ projectId, title, filename, version }) => ({ projectId, title, filename, version })),
        installedAt: new Date().toISOString(),
      }, gameDir);
      emit('done', `Сборка «${savedBuild.name}» готова: ${installed.length} модов`, 100, { buildId });
      this.logger?.info('vivoasst', `Built ${buildId} (${baseVersion}, ${loader}) with ${installed.length} mods; skipped ${skipped.length}`);
      return {
        separate: true,
        buildId,
        id: buildId,
        name: savedBuild.name || name,
        baseVersion,
        loader,
        loaderVersion,
        path: this.buildManager.path?.(buildId, gameDir) || allocated.dir,
        mods: installed,
        skipped,
        plan: {
          name: plan.name || name,
          mods: plan.mods,
          queries: plan.queries,
        },
      };
    } catch (error) {
      if (saved) {
        try { fs.rmSync(this.buildManager.path?.(buildId, gameDir) || allocated.dir, { recursive: true, force: true }); } catch {}
      }
      throw error;
    }
  }
}

module.exports = {
  VivoAsstManager,
  PLAN_SCHEMA,
  dedupeTerms,
  resolveVivoThreads,
  buildVivoRunArgs,
  CHAT_LOG_BUDGET,
  MODEL,
};

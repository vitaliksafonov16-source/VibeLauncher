'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { AppPaths } = require('../src/main/AppPaths');
const { BuildManager } = require('../src/main/BuildManager');
const {
  VivoAsstManager,
  PLAN_SCHEMA,
  dedupeTerms,
  resolveVivoThreads,
  buildVivoRunArgs,
} = require('../src/main/VivoAsstManager');
const { MODEL } = require('../src/main/VivoPlanner');

const PROJECTS = {
  AANobbMI: { id: 'AANobbMI', slug: 'sodium', title: 'Sodium', version: '0.6.13' },
  YL57xq9U: { id: 'YL57xq9U', slug: 'iris', title: 'Iris Shaders', version: '1.8.8' },
  '9s6osm5g': { id: '9s6osm5g', slug: 'create', title: 'Create', version: '0.5.1' },
  '9s6osm5h': { id: '9s6osm5h', slug: 'jei', title: 'JEI', version: '19.21.0' },
};

const SEARCH_HITS = {
  Sodium: [{ id: 'AANobbMI', slug: 'sodium', title: 'Sodium', downloads: 50000000 }],
  'Iris Shaders': [{ id: 'YL57xq9U', slug: 'iris', title: 'Iris Shaders', downloads: 30000000 }],
  Create: [{ id: '9s6osm5g', slug: 'create', title: 'Create', downloads: 20000000 }],
  JEI: [{ id: '9s6osm5h', slug: 'jei', title: 'JEI', downloads: 15000000 }],
  'Unknown Mod': [{ id: 'zzz', slug: 'random-optimization', title: 'Random Optimization', downloads: 10 }],
};

function createFixture({ overrides = {}, runtime = true } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vibe-vivo-'));
  const gameDir = path.join(root, 'game');
  fs.mkdirSync(gameDir, { recursive: true });
  const paths = new AppPaths(root, gameDir);
  paths.ensureBase();
  const logger = { info() {}, warn() {}, error() {} };
  const buildManager = new BuildManager({ paths, logger, installManager: null });
  const runtimeDir = path.join(root, 'runtime');
  fs.mkdirSync(runtimeDir, { recursive: true });
  if (runtime) fs.writeFileSync(path.join(runtimeDir, 'llama-completion.exe'), 'stub');
  const modelsDir = path.join(root, 'vivoasst', 'models');
  const settings = { getGameDir: () => gameDir, get: () => ({ gameDir, memoryMb: 2048 }) };
  const installManager = { getStatus: () => ({ state: 'installed' }) };
  const loaders = {
    calls: [],
    installFabric: async (versionId, dir, onProgress) => {
      loaders.calls.push({ type: 'fabric', versionId, dir });
      onProgress?.({ stage: 'fabric', message: 'Fabric libraries', percent: 50 });
      if (loaders.fabricError) throw loaders.fabricError;
      return { loaderVersion: '0.16.10' };
    },
    installForge: async (options) => {
      loaders.calls.push({ type: 'forge', versionId: options.versionId, dir: options.gameDir, settings: options.settings });
      options.onProgress?.({ stage: 'forge', message: 'Forge install', percent: 60 });
      if (loaders.forgeError) throw loaders.forgeError;
      return { loaderVersion: '47.3.0' };
    },
  };
  const modrinth = {
    searches: [],
    installs: [],
    installError: null,
    async search(options) {
      modrinth.searches.push(options);
      const hits = SEARCH_HITS[options.query] || [];
      return { hits, total: hits.length };
    },
    async install(options) {
      modrinth.installs.push(options);
      if (modrinth.installError) throw modrinth.installError;
      const project = PROJECTS[options.projectId];
      const directory = paths.instanceSubdir(options.versionId, options.target, options.gameDir);
      fs.mkdirSync(directory, { recursive: true });
      const filename = `${project.slug}-${project.version}.jar`;
      fs.writeFileSync(path.join(directory, filename), 'fake-jar');
      return {
        installed: [{
          projectId: project.id,
          title: project.title,
          version: project.version,
          filename,
          path: path.join(directory, filename),
        }],
      };
    },
  };
  const http = {
    calls: 0,
    async download(url, dest, options = {}) {
      http.calls += 1;
      if (http.handler) return http.handler(url, dest, options);
      throw new Error('unexpected download');
    },
  };
  const manager = new VivoAsstManager({
    paths,
    logger,
    http,
    appRoot: root,
    modrinth,
    buildManager,
    loaders,
    installManager,
    settings,
    runtimeDir,
    modelsDir,
    modelSize: 16,
    ...overrides,
  });
  return {
    root,
    gameDir,
    paths,
    logger,
    buildManager,
    runtimeDir,
    modelsDir,
    settings,
    installManager,
    loaders,
    modrinth,
    http,
    manager,
    cleanup: () => fs.rmSync(root, { recursive: true, force: true }),
  };
}

test('VivoAsst status reports runtime and model readiness', () => {
  const f = createFixture();
  try {
    let status = f.manager.status();
    assert.equal(status.ready, false);
    assert.equal(status.runtimeAvailable, true);
    assert.equal(status.model.installed, false);
    assert.equal(status.model.size, 16);
    assert.equal(status.model.filename, MODEL.filename);
    assert.equal(status.downloading, false);
    assert.deepEqual(status.runtime, { name: 'llama.cpp', version: 'b13522', license: 'MIT' });

    fs.mkdirSync(f.modelsDir, { recursive: true });
    fs.writeFileSync(path.join(f.modelsDir, MODEL.filename), Buffer.alloc(8));
    status = f.manager.status();
    assert.equal(status.model.installed, false);
    fs.writeFileSync(path.join(f.modelsDir, MODEL.filename), Buffer.alloc(16));
    status = f.manager.status();
    assert.equal(status.model.installed, true);
    assert.equal(status.ready, true);
    assert.equal(status.model.received, 16);
  } finally {
    f.cleanup();
  }

  const noRuntime = createFixture({ runtime: false });
  try {
    fs.mkdirSync(noRuntime.modelsDir, { recursive: true });
    fs.writeFileSync(path.join(noRuntime.modelsDir, MODEL.filename), Buffer.alloc(16));
    const status = noRuntime.manager.status();
    assert.equal(status.runtimeAvailable, false);
    assert.equal(status.model.installed, true);
    assert.equal(status.ready, false);
  } finally {
    noRuntime.cleanup();
  }
});

test('VivoAsst model download falls back to the mirror, emits progress and is idempotent', async () => {
  const f = createFixture();
  try {
    const events = [];
    f.http.handler = async (_url, dest, options) => {
      if (f.http.calls === 1) throw new Error('primary mirror offline');
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, Buffer.alloc(8, 1));
      options.onChunk?.(8, 8, 16);
      fs.appendFileSync(dest, Buffer.alloc(8, 2));
      options.onChunk?.(8, 16, 16);
      return { size: 16 };
    };

    const status = await f.manager.downloadModel((event) => events.push(event));
    assert.equal(f.http.calls, 2);
    assert.equal(status.ready, true);
    assert.equal(status.model.installed, true);
    assert.equal(status.model.received, 16);
    assert.equal(status.downloading, false);
    assert.equal(fs.statSync(path.join(f.modelsDir, MODEL.filename)).size, 16);
    assert.equal(fs.existsSync(path.join(f.modelsDir, `${MODEL.filename}.part`)), false);

    const chunk = events.find((event) => event.type === 'model-download' && event.received === 8);
    assert.ok(chunk, 'half-way progress event expected');
    assert.equal(chunk.percent, 50);
    const done = events.find((event) => event.stage === 'done');
    assert.equal(done.percent, 100);
    assert.equal(done.total, 16);

    const cachedEvents = [];
    const cached = await f.manager.downloadModel((event) => cachedEvents.push(event));
    assert.equal(cached.ready, true);
    assert.equal(f.http.calls, 2, 'cached model must not be downloaded again');
    assert.equal(cachedEvents.at(-1).stage, 'done');

    // A stray partial file is reported by status until a download finishes.
    fs.rmSync(path.join(f.modelsDir, MODEL.filename));
    fs.writeFileSync(path.join(f.modelsDir, `${MODEL.filename}.part`), Buffer.alloc(4));
    assert.equal(f.manager.status().model.received, 4);
    assert.equal(f.manager.status().model.installed, false);
  } finally {
    f.cleanup();
  }
});

test('VivoAsst model download rejects wrong sizes from every URL and cleans partial files', async () => {
  const f = createFixture({ overrides: { modelUrls: ['https://one.invalid/model.gguf', 'https://two.invalid/model.gguf'] } });
  try {
    const events = [];
    f.http.handler = async (_url, dest) => {
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, Buffer.alloc(15));
      return { size: 15 };
    };
    await assert.rejects(() => f.manager.downloadModel((event) => events.push(event)), /Не удалось скачать модель VivoAsst/);
    assert.equal(f.http.calls, 2);
    assert.equal(fs.existsSync(path.join(f.modelsDir, MODEL.filename)), false);
    assert.equal(fs.existsSync(path.join(f.modelsDir, `${MODEL.filename}.part`)), false);
    assert.equal(f.manager.status().model.installed, false);
    assert.equal(f.manager.status().downloading, false);
  } finally {
    f.cleanup();
  }
});

test('VivoAsst list planning is deterministic and works without the model', async () => {
  const f = createFixture({ runtime: false });
  try {
    const plan = await f.manager.plan({ mode: 'list', input: '- Sodium 0.6.13\nhttps://modrinth.com/mod/iris\nUnknown Mod\nSodium' });
    assert.deepEqual(plan, { mode: 'list', name: '', mods: ['Sodium', 'iris', 'Unknown Mod'], queries: [], valid: true });
    await assert.rejects(() => f.manager.plan({ mode: 'list', input: '  \n# only comment' }), /Не удалось разобрать список модов/);
    await assert.rejects(() => f.manager.plan({ mode: 'list', input: '   ' }), /Опишите сборку или вставьте список модов/);
  } finally {
    f.cleanup();
  }
});

test('VivoAsst description planning requires the runtime and model without a runner', async () => {
  const noRuntime = createFixture({ runtime: false });
  try {
    await assert.rejects(
      () => noRuntime.manager.plan({ mode: 'description', input: 'Сборка с Create', gameVersion: '1.21.5' }),
      /Компонент VivoAsst \(llama\.cpp\) не найден/,
    );
  } finally {
    noRuntime.cleanup();
  }
  const noModel = createFixture();
  try {
    await assert.rejects(
      () => noModel.manager.plan({ mode: 'description', input: 'Сборка с Create', gameVersion: '1.21.5' }),
      /Модель VivoAsst не установлена/,
    );
    await assert.rejects(
      () => noModel.manager.downloadModel().then(() => noModel.manager.plan({ mode: 'description', input: 'x' })),
      /unexpected download|Модель VivoAsst не установлена|Не удалось скачать/,
    );
  } finally {
    noModel.cleanup();
  }
});

test('VivoAsst description planning parses model JSON and falls back on invalid model output', async () => {
  const calls = [];
  let output = '```json\n{"name":"  Техно   сборка ","mods":["Create","JEI"],"queries":["create","jei"]}\n```';
  const f = createFixture({ runtime: false, overrides: { runner: async (prompt, options) => { calls.push({ prompt, options }); return output; } } });
  try {
    const plan = await f.manager.plan({ mode: 'description', input: 'Хочу техно-сборку с Create и JEI', gameVersion: '1.21.5', loader: 'forge', count: 4 });
    assert.equal(plan.valid, true);
    assert.equal(plan.name, 'Техно сборка');
    assert.deepEqual(plan.mods, ['Create', 'JEI']);
    assert.deepEqual(plan.queries, ['create', 'jei']);
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0].options, { schema: PLAN_SCHEMA });
    assert.match(calls[0].prompt, /Minecraft: 1\.21\.5/);
    assert.match(calls[0].prompt, /Загрузчик: Forge/);
    assert.match(calls[0].prompt, /Модов: до 4/);
    assert.match(calls[0].prompt, /Хочу техно-сборку с Create и JEI/);
    const schema = JSON.parse(PLAN_SCHEMA);
    assert.deepEqual(schema.required, ['name', 'mods', 'queries']);
    assert.equal(schema.additionalProperties, false);

    output = 'Извините, не могу вернуть JSON [end of text]';
    const fallback = await f.manager.plan({ mode: 'description', input: 'Хочу магию и рюкзаки', gameVersion: '1.20.1', loader: 'fabric' });
    assert.equal(fallback.valid, true);
    assert.equal(fallback.name, 'Сборка VivoAsst');
    assert.deepEqual(fallback.mods, []);
    assert.ok(fallback.queries.includes('magic'));
    assert.ok(fallback.queries.includes('storage'));

    output = '';
    const runner = async () => { throw new Error('Модель упала'); };
    const failed = createFixture({ runtime: false, overrides: { runner } });
    try {
      await assert.rejects(
        () => failed.manager.plan({ mode: 'description', input: 'Сборка', gameVersion: '1.21.5' }),
        /Модель упала/,
      );
    } finally {
      failed.cleanup();
    }
  } finally {
    f.cleanup();
  }
});

test('VivoAsst builds a real separate Fabric modpack from a plain mod list', async () => {
  const f = createFixture();
  try {
    const events = [];
    const result = await f.manager.build({
      mode: 'list',
      input: 'Sodium 0.6.13\nIris Shaders\nUnknown Mod\nhttps://modrinth.com/mod/sodium',
      versionId: '1.21.5',
      loader: 'fabric',
    }, (event) => events.push(event));

    assert.equal(result.separate, true);
    assert.equal(result.id, result.buildId);
    assert.equal(result.buildId, 'mody-vivoasst');
    assert.equal(result.baseVersion, '1.21.5');
    assert.equal(result.loader, 'fabric');
    assert.equal(result.loaderVersion, '0.16.10');
    assert.equal(result.name, 'Моды VivoAsst');
    assert.equal(result.path, f.paths.instanceDir(result.buildId, f.gameDir));
    assert.deepEqual(result.mods.map((mod) => mod.title), ['Sodium', 'Iris Shaders']);
    assert.deepEqual(result.mods.map((mod) => mod.filename), ['sodium-0.6.13.jar', 'iris-1.8.8.jar']);
    assert.equal(result.skipped.length, 1);
    assert.equal(result.skipped[0].query, 'Unknown Mod');
    assert.match(result.skipped[0].reason, /Не найдено/);
    assert.deepEqual(result.plan, { name: 'Моды VivoAsst', mods: ['Sodium', 'Iris Shaders', 'Unknown Mod'], queries: [] });

    // Real files, manifest and loader registration exist on disk.
    for (const mod of result.mods) {
      assert.equal(fs.existsSync(path.join(result.path, 'mods', mod.filename)), true);
    }
    const manifest = JSON.parse(fs.readFileSync(path.join(result.path, 'vibelauncher-build.json'), 'utf8'));
    assert.equal(manifest.id, 'mody-vivoasst');
    assert.equal(manifest.baseVersion, '1.21.5');
    assert.equal(manifest.loader, 'fabric');
    assert.equal(manifest.loaderVersion, '0.16.10');
    assert.equal(manifest.source, 'vivoasst');
    assert.equal(manifest.mods.length, 2);
    assert.equal(manifest.mods[0].projectId, 'AANobbMI');
    assert.ok(manifest.installedAt);
    assert.equal(f.buildManager.resolve(result.buildId, f.gameDir).baseVersion, '1.21.5');
    assert.deepEqual(f.buildManager.list(f.gameDir).map((build) => build.id), ['mody-vivoasst']);

    assert.deepEqual(f.loaders.calls, [{ type: 'fabric', versionId: 'mody-vivoasst', dir: f.gameDir }]);
    assert.deepEqual(f.loaders.calls[0].dir, f.gameDir);
    assert.equal(f.modrinth.searches.every((options) => options.type === 'mods' && options.gameVersion === '1.21.5' && options.loaders.join() === 'fabric'), true);
    assert.deepEqual(f.modrinth.installs.map((options) => options.projectId), ['AANobbMI', 'YL57xq9U']);
    assert.equal(f.modrinth.installs.every((options) => options.versionId === 'mody-vivoasst' && options.target === 'mods' && options.gameDir === f.gameDir && options.loaders.join() === 'fabric'), true);

    const stages = events.map((event) => event.stage);
    assert.ok(stages.includes('planning'));
    assert.ok(stages.includes('search'));
    assert.ok(stages.includes('loader'));
    assert.ok(stages.includes('mods'));
    const done = events.find((event) => event.stage === 'done');
    assert.equal(done.percent, 100);
    assert.equal(done.buildId, 'mody-vivoasst');
    assert.match(done.message, /2 модов/);
    assert.equal(events.every((event) => event.type === 'build' && event.buildId || event.stage === 'planning' || event.stage === 'search'), true);
  } finally {
    f.cleanup();
  }
});

test('VivoAsst builds from a natural-language description through the model plan', async () => {
  const prompts = [];
  const f = createFixture({
    runtime: false,
    overrides: {
      runner: async (prompt) => {
        prompts.push(prompt);
        return '{"name":"Техно-выживание","mods":["Create","JEI"],"queries":["create","jei"]}';
      },
    },
  });
  try {
    const description = 'Хочу техно-сборку с Create и JEI для автоматизации';
    const events = [];
    const result = await f.manager.build({
      mode: 'description',
      input: description,
      versionId: '1.21.5',
      loader: 'fabric',
      count: 2,
    }, (event) => events.push(event));

    assert.equal(result.separate, true);
    assert.equal(result.name, 'Техно-выживание');
    assert.equal(result.buildId, 'tehno-vyzhivanie');
    assert.equal(result.baseVersion, '1.21.5');
    assert.equal(result.loader, 'fabric');
    assert.deepEqual(result.mods.map((mod) => mod.title), ['Create', 'JEI']);
    assert.deepEqual(result.skipped, []);
    assert.deepEqual(result.plan, {
      name: 'Техно-выживание',
      mods: ['Create', 'JEI'],
      queries: ['create', 'jei'],
    });
    assert.equal(prompts.length, 1);
    assert.match(prompts[0], /Хочу техно-сборку с Create и JEI для автоматизации/);
    assert.match(prompts[0], /Minecraft: 1\.21\.5/);
    assert.match(prompts[0], /Модов: до 2/);

    const manifest = f.buildManager.resolve(result.buildId, f.gameDir);
    assert.equal(manifest.name, 'Техно-выживание');
    assert.equal(manifest.description, description);
    assert.equal(manifest.source, 'vivoasst');
    assert.equal(manifest.mods.length, 2);
    assert.equal(f.modrinth.searches.length, 2, 'count limit must stop after the planned mods are resolved');
    assert.equal(fs.existsSync(path.join(result.path, 'mods', 'create-0.5.1.jar')), true);
    assert.equal(fs.existsSync(path.join(result.path, 'mods', 'jei-19.21.0.jar')), true);
  } finally {
    f.cleanup();
  }
});

test('VivoAsst respects an existing build base version and loader', async () => {
  const f = createFixture();
  try {
    f.buildManager.save({ id: 'forge-pack', name: 'Forge Pack', baseVersion: '1.20.1', loader: 'forge', loaderVersion: '47.2.0' }, f.gameDir);
    const result = await f.manager.build({
      mode: 'list',
      input: 'JEI',
      versionId: 'forge-pack',
      loader: 'fabric',
    });
    assert.equal(result.baseVersion, '1.20.1');
    assert.equal(result.loader, 'forge');
    assert.equal(result.loaderVersion, '47.3.0');
    assert.equal(result.buildId, 'mody-vivoasst');
    assert.equal(result.name, 'Моды VivoAsst');
    assert.deepEqual(f.loaders.calls.map((call) => call.type), ['forge']);
    assert.deepEqual(f.loaders.calls[0].settings, { gameDir: f.gameDir, memoryMb: 2048 });
    assert.equal(f.modrinth.searches[0].gameVersion, '1.20.1');
    assert.equal(f.modrinth.searches[0].loaders.join(), 'forge');
    assert.equal(f.buildManager.resolve('forge-pack', f.gameDir).loaderVersion, '47.2.0');
    assert.equal(f.buildManager.resolve(result.buildId, f.gameDir).loader, 'forge');
    assert.equal(fs.existsSync(path.join(f.paths.instanceDir('forge-pack', f.gameDir), 'vibelauncher-build.json')), true);
  } finally {
    f.cleanup();
  }
});

test('VivoAsst validates build input and cleans up failed builds without touching existing ones', async () => {
  const f = createFixture();
  try {
    f.buildManager.save({ id: 'keeper', name: 'Keeper', baseVersion: '1.21.5', loader: 'fabric' }, f.gameDir);

    await assert.rejects(() => f.manager.build({ mode: 'list', input: '', versionId: '1.21.5' }), /Опишите сборку или вставьте список модов/);
    await assert.rejects(() => f.manager.build({ mode: 'list', input: 'Sodium', versionId: '' }), /Сначала выберите установленную версию/);

    f.installManager.getStatus = () => ({ state: 'missing' });
    await assert.rejects(() => f.manager.build({ mode: 'list', input: 'Sodium', versionId: '1.21.5' }), /Сначала установите Minecraft 1\.21\.5/);
    f.installManager.getStatus = () => ({ state: 'installed' });

    // No Modrinth match: nothing is allocated on disk.
    await assert.rejects(
      () => f.manager.build({ mode: 'list', input: 'Unknown Mod', versionId: '1.21.5' }),
      /Не удалось подобрать моды на Modrinth/,
    );
    assert.deepEqual(f.buildManager.list(f.gameDir).map((build) => build.id), ['keeper']);

    // Loader failure removes only the new build directory.
    f.loaders.fabricError = new Error('Fabric Meta недоступен');
    await assert.rejects(() => f.manager.build({ mode: 'list', input: 'Sodium', versionId: '1.21.5' }), /Fabric Meta недоступен/);
    assert.equal(fs.existsSync(f.paths.instanceDir('mody-vivoasst', f.gameDir)), false);
    assert.deepEqual(f.buildManager.list(f.gameDir).map((build) => build.id), ['keeper']);
    f.loaders.fabricError = null;

    // Every mod install fails: the build is rolled back as well.
    f.modrinth.installError = new Error('Файл занят');
    await assert.rejects(
      () => f.manager.build({ mode: 'list', input: 'Sodium', versionId: '1.21.5' }),
      /Не удалось установить ни один мод.*Файл занят/,
    );
    assert.equal(fs.existsSync(f.paths.instanceDir('mody-vivoasst', f.gameDir)), false);
    assert.deepEqual(f.buildManager.list(f.gameDir).map((build) => build.id), ['keeper']);
    f.modrinth.installError = null;

    // Existing keeper build still loads and can still be used as a base.
    const result = await f.manager.build({ mode: 'list', input: 'Sodium', versionId: 'keeper' });
    assert.equal(result.baseVersion, '1.21.5');
    assert.equal(result.loader, 'fabric');
    assert.equal(f.buildManager.list(f.gameDir).length, 2);
    assert.equal(f.buildManager.resolve('keeper', f.gameDir).name, 'Keeper');
  } finally {
    f.cleanup();
  }
});

test('VivoAsst auto-detects a plain mod list without any mode flag or model', async () => {
  const f = createFixture();
  try {
    const result = await f.manager.build({
      input: 'Sodium 0.6.13\nIris Shaders\nhttps://modrinth.com/mod/sodium',
      versionId: '1.21.5',
      loader: 'fabric',
    });
    assert.equal(result.baseVersion, '1.21.5');
    assert.equal(result.name, 'Моды VivoAsst');
    assert.equal(result.plan.name, 'Моды VivoAsst');
    assert.deepEqual(result.mods.map((mod) => mod.title), ['Sodium', 'Iris Shaders']);
    assert.deepEqual(result.plan.mods, ['Sodium', 'Iris Shaders']);
    const plan = await f.manager.plan({ input: 'Create\nJEI' });
    assert.equal(plan.mode, 'list');
    assert.deepEqual(plan.mods, ['Create', 'JEI']);
  } finally {
    f.cleanup();
  }
});

test('VivoAsst auto-detects a description and routes it through the model plan', async () => {
  const noModel = createFixture();
  try {
    await assert.rejects(
      () => noModel.manager.build({ input: 'Сборка для выживания с Create и рюкзаками', versionId: '1.21.5' }),
      /Модель VivoAsst не установлена/,
    );
    assert.deepEqual(noModel.buildManager.list(noModel.gameDir), []);
  } finally {
    noModel.cleanup();
  }

  const prompts = [];
  const f = createFixture({
    runtime: false,
    overrides: {
      runner: async (prompt) => {
        prompts.push(prompt);
        return '{"name":"Выживание","mods":["Create","JEI"],"queries":["create","jei"]}';
      },
    },
  });
  try {
    const plan = await f.manager.plan({ input: 'Хочу сборку для выживания с Create и автоматизацией', gameVersion: '1.21.5', loader: 'fabric', count: 2 });
    assert.equal(plan.mode, 'description');
    assert.equal(plan.name, 'Выживание');
    assert.match(prompts[0], /Хочу сборку для выживания с Create и автоматизацией/);
    assert.match(prompts[0], /"mods":\[/);
  } finally {
    f.cleanup();
  }
});

test('VivoAsst chat answers through the model with launcher logs, crash reports and history', async () => {
  const calls = [];
  const f = createFixture({
    runtime: false,
    overrides: {
      runner: async (prompt, options) => {
        calls.push({ prompt, options });
        return 'Судя по логу, не хватает памяти. Увеличь память в настройках.[end of text]';
      },
    },
  });
  try {
    fs.mkdirSync(path.dirname(f.paths.logFile()), { recursive: true });
    fs.writeFileSync(f.paths.logFile(), '[INFO] launcher started\n[ERROR] Не удалось запустить игру: Java heap space\n', 'utf8');
    const instanceDir = f.paths.instanceDir('1.21.5', f.gameDir);
    fs.mkdirSync(path.join(instanceDir, 'crash-reports'), { recursive: true });
    fs.writeFileSync(path.join(instanceDir, 'crash-reports', 'crash-2026-12-22.txt'), 'java.lang.OutOfMemoryError: Java heap space\n', 'utf8');

    const events = [];
    const result = await f.manager.chat({
      message: 'Виво, разбери ошибку из логов',
      history: [
        { role: 'user', content: 'Привет' },
        { role: 'assistant', content: 'Привет! Чем помочь?' },
      ],
      instanceId: '1.21.5',
    }, (event) => events.push(event));

    assert.equal(result.reply, 'Судя по логу, не хватает памяти. Увеличь память в настройках.');
    assert.equal(result.logsIncluded, true);
    assert.equal(result.model, MODEL.name);
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0].options, { schema: null });
    assert.match(calls[0].prompt, /^<\|im_start\|>system/);
    assert.match(calls[0].prompt, /Фрагмент логов/);
    assert.match(calls[0].prompt, /Java heap space/);
    assert.match(calls[0].prompt, /crash-2026-12-22\.txt/);
    assert.match(calls[0].prompt, /<\|im_start\|>user\nПривет<\|im_end\|>/);
    assert.match(calls[0].prompt, /<\|im_start\|>assistant\nПривет! Чем помочь\?<\|im_end\|>/);
    assert.match(calls[0].prompt, /<\|im_start\|>user\nВиво, разбери ошибку из логов<\|im_end\|>\n<\|im_start\|>assistant\n$/);
    assert.deepEqual(events.map((event) => event.stage), ['thinking', 'done']);

    calls.length = 0;
    const withoutLogs = await f.manager.chat({ message: 'Что нового в Minecraft?', includeLogs: false });
    assert.equal(withoutLogs.logsIncluded, false);
    assert.equal(calls[0].prompt.includes('Java heap space'), false);
    assert.match(calls[0].prompt, /Что нового в Minecraft\?/);

    await assert.rejects(() => f.manager.chat({ message: '   ' }), /Напишите сообщение для Виво/);
    const noModel = createFixture();
    try {
      await assert.rejects(() => noModel.manager.chat({ message: 'Привет' }), /Модель VivoAsst не установлена/);
    } finally {
      noModel.cleanup();
    }
    const noRuntime = createFixture({ runtime: false });
    try {
      await assert.rejects(() => noRuntime.manager.chat({ message: 'Привет' }), /Компонент запуска VivoAsst \(llama\.cpp\) не найден/);
    } finally {
      noRuntime.cleanup();
    }
  } finally {
    f.cleanup();
  }
});

test('VivoAsst inference uses more CPU threads and bounded chat context', () => {
  assert.equal(resolveVivoThreads(16), 14);
  assert.equal(resolveVivoThreads(8), 6);
  assert.equal(resolveVivoThreads(4), 4);
  assert.equal(resolveVivoThreads(2), 2);
  const old = process.env.VIBE_VIVO_THREADS;
  process.env.VIBE_VIVO_THREADS = '10';
  try {
    assert.equal(resolveVivoThreads(16), 10);
  } finally {
    if (old === undefined) delete process.env.VIBE_VIVO_THREADS;
    else process.env.VIBE_VIVO_THREADS = old;
  }
  const args = buildVivoRunArgs({
    modelFile: 'model.gguf',
    prompt: 'prompt',
    maxTokens: 220,
    contextSize: 3072,
    threads: 14,
    temperature: 0.45,
    topP: 0.9,
    seed: -1,
    schema: null,
  });
  assert.equal(args[args.indexOf('-t') + 1], '14');
  assert.equal(args[args.indexOf('-c') + 1], '3072');
  assert.equal(args[args.indexOf('-n') + 1], '220');
  assert.equal(args.includes('-j'), false);
  const planArgs = buildVivoRunArgs({
    modelFile: 'model.gguf',
    prompt: 'prompt',
    maxTokens: 320,
    contextSize: 4096,
    threads: 14,
    temperature: 0.15,
    topP: 0.9,
    seed: 42,
    schema: PLAN_SCHEMA,
  });
  assert.equal(planArgs[planArgs.indexOf('-j') + 1], PLAN_SCHEMA);
});

test('VivoAsst chat emits streaming partial replies before the final answer', async () => {
  const f = createFixture();
  try {
    fs.mkdirSync(f.modelsDir, { recursive: true });
    fs.writeFileSync(path.join(f.modelsDir, MODEL.filename), Buffer.alloc(16));
    let seenOptions = null;
    f.manager.runModel = async (_prompt, options) => {
      seenOptions = options;
      options.onPartial('Привет');
      options.onPartial('Привет, мир');
      return 'Привет, мир!<|im_end|>';
    };
    const events = [];
    const result = await f.manager.chat({ message: 'Привет', includeLogs: false }, (event) => events.push(event));
    assert.equal(result.reply, 'Привет, мир!');
    assert.equal(seenOptions.maxTokens, 220);
    assert.equal(seenOptions.contextSize, 3072);
    assert.equal(typeof seenOptions.onPartial, 'function');
    assert.deepEqual(events.map((event) => event.stage), ['thinking', 'streaming', 'streaming', 'done']);
    assert.equal(events[1].partial, 'Привет');
    assert.equal(events[1].type, 'chat');
  } finally {
    f.cleanup();
  }
});

test('dedupeTerms normalizes duplicate search terms', () => {
  assert.deepEqual(dedupeTerms(['Sodium', ' sodium ', 'S', '', '  ', 'Iris', 'sodium']), ['Sodium', 'Iris']);
  assert.deepEqual(dedupeTerms([], 5), []);
  assert.deepEqual(dedupeTerms(['aa', 'bb', 'cc', 'dd'], 2), ['aa', 'bb']);
});

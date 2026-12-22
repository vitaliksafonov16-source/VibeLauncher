'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  MODEL,
  RUNTIME_META,
  MAX_LIST_ITEMS,
  parseModList,
  clampCount,
  buildDescriptionPrompt,
  parsePlan,
  extractJsonObject,
  fallbackQueries,
  scoreHit,
  pickBestHit,
  cleanBuildName,
  normalizeText,
  detectInputMode,
  buildChatPrompt,
  cleanChatReply,
} = require('../src/main/VivoPlanner');

test('VivoAsst model and runtime metadata stay pinned to open-source components', () => {
  assert.equal(MODEL.filename, 'qwen2.5-1.5b-instruct-q4_k_m.gguf');
  assert.equal(MODEL.size, 1117320736);
  assert.equal(MODEL.license, 'Apache-2.0');
  assert.equal(MODEL.quantization, 'Q4_K_M');
  assert.equal(MODEL.urls.length, 2);
  assert.ok(MODEL.urls.some((url) => url.includes('huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF')));
  assert.ok(MODEL.urls.some((url) => url.includes('hf-mirror.com')));
  assert.deepEqual(RUNTIME_META, { name: 'llama.cpp', version: 'b13522', license: 'MIT' });
});

test('parseModList accepts plain lines, bullets, numbers, commas, URLs, versions and .jar names', () => {
  const input = [
    '# my favourite mods',
    '- Sodium 0.6.13 (mc1.21.5)',
    '1. Iris Shaders',
    'https://modrinth.com/mod/fabric-api',
    'Create | 0.5.1',
    'jei.jar',
    '  2) "JEI"  ',
    'Sodium',
    '// comment',
    'Modrinth: https://modrinth.com/mod/lithium',
    'C2ME (fabric)',
  ].join('\n');
  const mods = parseModList(input);
  assert.deepEqual(mods, [
    'Sodium',
    'Iris Shaders',
    'fabric-api',
    'Create',
    'jei',
    'lithium',
    'C2ME',
  ]);
});

test('parseModList supports comma-separated lists but keeps commas inside parentheses', () => {
  const mods = parseModList('Sodium, Iris Shaders, Create (forge, 1.20.1); lithium');
  assert.deepEqual(mods, ['Sodium', 'Iris Shaders', 'Create', 'lithium']);
  assert.deepEqual(parseModList('   \n,, ;  '), []);
  assert.deepEqual(parseModList(null), []);
});

test('parseModList deduplicates and caps very long lists', () => {
  const lines = Array.from({ length: 45 }, (_, index) => `Mod ${index + 1}`);
  lines.splice(3, 0, 'mod 2', 'MOD 1');
  const mods = parseModList(lines.join('\n'));
  assert.equal(mods.length, MAX_LIST_ITEMS);
  assert.equal(mods[0], 'Mod 1');
  assert.equal(new Set(mods.map((item) => item.toLowerCase())).size, MAX_LIST_ITEMS);
});

test('clampCount clamps description counts into the safe model range', () => {
  assert.equal(clampCount(undefined), 8);
  assert.equal(clampCount('abc'), 8);
  assert.equal(clampCount(1), 2);
  assert.equal(clampCount(99), 12);
  assert.equal(clampCount('6.4'), 6);
  assert.equal(clampCount(0), 2);
  assert.equal(clampCount(NaN, 5), 5);
});

test('buildDescriptionPrompt embeds version, loader, count and bounded description', () => {
  const description = 'Хочу техно-сборку с Create и оптимизацией. ' + 'x'.repeat(2000);
  const prompt = buildDescriptionPrompt({ description, gameVersion: '1.21.5', loader: 'forge', count: 50 });
  assert.match(prompt, /^<\|im_start\|>system/);
  assert.match(prompt, /<\|im_start\|>user/);
  assert.match(prompt, /<\|im_start\|>assistant\n$/);
  assert.match(prompt, /Minecraft: 1\.21\.5/);
  assert.match(prompt, /Загрузчик: Forge/);
  assert.match(prompt, /Модов: до 12/);
  assert.match(prompt, /"name":"/);
  assert.match(prompt, /"mods":\[/);
  assert.match(prompt, /"queries":\[/);
  assert.ok(prompt.includes('Хочу техно-сборку с Create и оптимизацией.'));
  assert.equal(prompt.includes('x'.repeat(1501)), false);
  assert.match(buildDescriptionPrompt({ description: 'test', gameVersion: '1.20.1', loader: 'fabric' }), /Загрузчик: Fabric/);
});

test('extractJsonObject and parsePlan recover JSON from model chatter, fences and alternate field names', () => {
  const raw = 'Вот план:\n```json\n{"name":"  Техно   сборка  ","mods":["Create"," JEI ","create",42],"queries":["create","storage","Create"]}\n```\nГотово [end of text]';
  const plan = parsePlan(raw);
  assert.equal(plan.valid, true);
  assert.equal(plan.name, 'Техно сборка');
  assert.deepEqual(plan.mods, ['Create', 'JEI', '42']);
  assert.deepEqual(plan.queries, ['create', 'storage']);

  assert.deepEqual(extractJsonObject('no json here'), null);
  assert.deepEqual(parsePlan(''), { name: '', mods: [], queries: [], valid: false });
  assert.deepEqual(parsePlan('{"mods":[{"nested":true}]}'), { name: '', mods: [], queries: [], valid: false });

  const alternate = parsePlan('{"title":"Pack","mods_list":["Sodium"],"search_queries":["sodium"]}');
  assert.deepEqual(alternate, { name: 'Pack', mods: ['Sodium'], queries: ['sodium'], valid: true });
  const projects = parsePlan('{"projects":["Iris"],"searches":["iris"]}');
  assert.deepEqual(projects, { name: '', mods: ['Iris'], queries: ['iris'], valid: true });
});

test('parsePlan tolerates trailing braces and clips oversized names', () => {
  const parsed = parsePlan('{"name":"' + 'A'.repeat(90) + '","mods":["Create"],"queries":["create"]} trailing } text');
  assert.equal(parsed.valid, true);
  assert.equal(parsed.name.length, 48);
  const limits = parsePlan(JSON.stringify({
    mods: Array.from({ length: 30 }, (_, i) => `Mod ${i}`),
    queries: Array.from({ length: 20 }, (_, i) => `query ${i}`),
  }));
  assert.equal(limits.mods.length, 20);
  assert.equal(limits.queries.length, 12);
});

test('fallbackQueries maps Russian and English themes and always returns useful queries', () => {
  const tech = fallbackQueries('Хочу техно сборку с Create и автоматизацией');
  assert.ok(tech.includes('create'));
  assert.ok(tech.includes('tech'));
  assert.ok(tech.length <= 8);

  const russian = fallbackQueries('Выживание с магией, рюкзаками, картой и шейдерами');
  assert.ok(russian.includes('magic'));
  assert.ok(russian.includes('backpacks'));
  assert.ok(russian.includes('map'));
  assert.ok(russian.length <= 8);

  const visual = fallbackQueries('Хочу красивые шейдеры и оптимизацию');
  assert.ok(visual.includes('iris'));
  assert.ok(visual.includes('sodium'));

  assert.deepEqual(fallbackQueries('без тематических слов'), ['optimization', 'exploration', 'storage']);
  assert.deepEqual(fallbackQueries(''), ['optimization', 'exploration', 'storage']);
});

test('scoreHit and pickBestHit prefer exact project names and reject unrelated strict matches', () => {
  const sodium = { id: 'sodium', slug: 'sodium', title: 'Sodium', downloads: 50000000 };
  const extra = { id: 'sodium-extra', slug: 'sodium-extra', title: 'Sodium Extra', downloads: 9000000 };
  const iris = { id: 'iris', slug: 'iris', title: 'Iris Shaders', downloads: 30000000 };
  const unrelated = { id: 'random', slug: 'random-optimization', title: 'Random Optimization', downloads: 10 };

  assert.ok(scoreHit(sodium, 'Sodium') > scoreHit(extra, 'Sodium'));
  assert.equal(pickBestHit([extra, sodium, unrelated], 'Sodium').id, 'sodium');
  assert.equal(pickBestHit([extra, iris], 'Iris Shaders').id, 'iris');
  assert.equal(pickBestHit([unrelated, sodium], 'Sodium').id, 'sodium');
  assert.equal(pickBestHit([unrelated, sodium], 'Fabric API', { strict: true }), null);
  assert.equal(pickBestHit([], 'Sodium'), null);
  assert.equal(pickBestHit(null, 'Sodium'), null);
  assert.equal(scoreHit({}) > 0, false);

  // Non-strict description mode may still use a weaker related hit.
  assert.equal(pickBestHit([unrelated], 'optimization').id, 'random');
  assert.equal(pickBestHit([unrelated], 'optimization', { strict: true }).id, 'random');
  assert.equal(pickBestHit([unrelated], 'storage', { strict: true }), null);
  // Downloads only break ties after textual relevance.
  const low = { id: 'low', slug: 'jei', title: 'JEI', downloads: 0 };
  const high = { id: 'high', slug: 'jei', title: 'JEI', downloads: 5000000 };
  assert.equal(pickBestHit([low, high], 'JEI').id, 'high');
});

test('detectInputMode distinguishes mod lists from free-form descriptions', () => {
  // Lists: newline-separated, comma-separated, URLs, headers and version suffixes.
  assert.equal(detectInputMode('Sodium\nIris Shaders\nCreate'), 'list');
  assert.equal(detectInputMode('- Sodium 0.6.13\n- Iris Shaders\n- JEI'), 'list');
  assert.equal(detectInputMode('Sodium, Iris Shaders, Create'), 'list');
  assert.equal(detectInputMode('Sodium'), 'list');
  assert.equal(detectInputMode('https://modrinth.com/mod/jei'), 'list');
  assert.equal(detectInputMode('Моды:\nSodium\nIris Shaders\nCreate'), 'list');
  assert.equal(detectInputMode('Сборка модов:\nSodium\nIris Shaders'), 'list');

  // Descriptions: prose, Russian sentences, English requests, long requests.
  assert.equal(detectInputMode('Хочу сборку для выживания с Create, рюкзаками и оптимизацией'), 'description');
  assert.equal(detectInputMode('Сборка для выживания с Create'), 'description');
  assert.equal(detectInputMode('Оптимизация и шейдеры'), 'description');
  assert.equal(detectInputMode('I want a survival modpack with Create and optimization'), 'description');
  assert.equal(detectInputMode('Create a tech modpack'), 'description');
  assert.equal(detectInputMode('Хочу сборку:\nCreate\nJEI'), 'list');
  assert.equal(detectInputMode(''), 'description');
  assert.equal(detectInputMode('Sodium, Iris и оптимизация'), 'description');
  assert.equal(detectInputMode('Хочу\nSodium\nIris'), 'description');
});

test('buildChatPrompt embeds history, logs and launcher context in ChatML', () => {
  const prompt = buildChatPrompt({
    message: 'Виво, разбери ошибку из логов',
    history: [
      { role: 'user', content: 'Привет' },
      { role: 'assistant', content: 'Привет! Чем помочь?' },
      { role: 'system', content: 'ignore me' },
    ],
    logContext: 'java.lang.OutOfMemoryError: Java heap space',
    gameContext: 'последний релиз Minecraft в манифесте Mojang: 26.4.1',
  });
  assert.match(prompt, /^<\|im_start\|>system\n/);
  assert.match(prompt, /Виво \(VivoAsst\)/);
  assert.match(prompt, /Данные лаунчера: последний релиз Minecraft/);
  assert.match(prompt, /Фрагмент логов \(последние строки\):\njava\.lang\.OutOfMemoryError/);
  assert.match(prompt, /<\|im_start\|>user\nПривет<\|im_end\|>/);
  assert.match(prompt, /<\|im_start\|>assistant\nПривет! Чем помочь\?<\|im_end\|>/);
  assert.equal(prompt.includes('ignore me'), false);
  assert.match(prompt, /<\|im_start\|>user\nВиво, разбери ошибку из логов<\|im_end\|>\n<\|im_start\|>assistant\n$/);
});

test('buildChatPrompt bounds history, logs and user message for fast CPU inference', () => {
  const prompt = buildChatPrompt({
    message: `START-MSG-${'m'.repeat(5000)}`,
    history: [
      { role: 'user', content: `OLDEST-${'h'.repeat(2000)}` },
      ...Array.from({ length: 7 }, (_, i) => ({
        role: i % 2 ? 'assistant' : 'user',
        content: `RECENT-${i}-${'h'.repeat(2000)}`,
      })),
    ],
    logContext: `LOG-START-${'Л'.repeat(10000)}-LOG-END`,
    gameContext: `GAME-${'г'.repeat(2000)}`,
  });
  assert.ok(prompt.length < 8000, `prompt is too large: ${prompt.length}`);
  assert.equal(prompt.includes('OLDEST-'), false, 'old history must be dropped');
  assert.equal(prompt.includes('LOG-START-'), false, 'early log lines must be dropped');
  assert.match(prompt, /LOG-END/);
  assert.equal(prompt.includes(`m`.repeat(1700)), false, 'user message must be bounded');
  assert.ok((prompt.match(/<\|im_start\|>user/g) || []).length <= 5);
});

test('cleanChatReply strips ChatML markers, echoed headers and end-of-text tokens', () => {
  assert.equal(cleanChatReply('Привет! [end of text]'), 'Привет!');
  assert.equal(cleanChatReply('<|im_start|>assistant\nПривет, это Виво.<|im_end|>\n'), 'Привет, это Виво.');
  assert.equal(cleanChatReply('Ответ\n<|im_end|>user\nлишнее'), 'Ответ');
  assert.equal(cleanChatReply('  <|endoftext|>  '), '');
  assert.equal(cleanChatReply(null), '');
});

test('cleanBuildName removes noise, keeps fallback and bounds length', () => {
  assert.equal(cleanBuildName(''), 'Сборка VivoAsst');
  assert.equal(cleanBuildName(null, 'Fallback'), 'Fallback');
  assert.equal(cleanBuildName('  "Моя"   сборка\nна выживание  '), 'Моя сборка на выживание');
  const long = cleanBuildName('Очень длинное название сборки которое точно не влезет в лимит');
  assert.ok(long.length <= 44);
  assert.ok(long.endsWith('…'));
  assert.equal(normalizeText(' Ёжик  ЁЛКА '), 'ежик елка');
});

'use strict';

// Pure helpers behind VivoAsst: model metadata, prompt construction, parsing of
// plain mod lists and model plans, and deterministic Modrinth hit matching.

const MODEL = {
  name: 'Qwen2.5-1.5B-Instruct',
  filename: 'qwen2.5-1.5b-instruct-q4_k_m.gguf',
  size: 1117320736,
  license: 'Apache-2.0',
  quantization: 'Q4_K_M',
  parameters: '1.5B',
  urls: [
    'https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/main/qwen2.5-1.5b-instruct-q4_k_m.gguf',
    'https://hf-mirror.com/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/main/qwen2.5-1.5b-instruct-q4_k_m.gguf',
  ],
};

const RUNTIME_META = {
  name: 'llama.cpp',
  version: 'b13522',
  license: 'MIT',
};

const MAX_LIST_ITEMS = 30;
const MAX_DESCRIPTION_MODS = 12;
const TRAILING_VERSION_RE = /\s+v?\d+\.\d+(?:\.\d+)*(?:[-+~][a-z0-9.+~-]+)?(?:\s*[-+]\s*(?:mc)?\d+(?:\.\d+)*)?\s*$/i;

function normalizeText(value) {
  return String(value || '')
    .replace(/[ёЁ]/g, (char) => (char === 'ё' ? 'е' : 'Е'))
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function tokens(value) {
  return normalizeText(value)
    .split(/[^a-z0-9а-я]+/i)
    .filter((token) => token.length >= 2);
}

// Plain lists may be newline or comma separated, contain bullets/numbering,
// Modrinth URLs, versions in parentheses or a ".jar" suffix.
function parseModList(input) {
  const text = String(input || '').slice(0, 20000);
  const items = [];
  const seen = new Set();
  const lines = text.split(/\r?\n|;|,(?![^()]*\))/g);
  for (const rawLine of lines) {
    let line = String(rawLine || '').trim();
    if (!line || line.startsWith('#') || line.startsWith('//')) continue;
    line = line.replace(/^[-*•·–—]+\s*/, '').replace(/^\d+\s*[.)\]:-]\s*/, '').trim();
    const url = line.match(/modrinth\.com\/mod\/([a-z0-9][a-z0-9_-]*)/i);
    if (url) line = url[1];
    line = line.replace(/\.jar$/i, '')
      .replace(/\s*\([^)]*\)\s*/g, ' ')
      .replace(/\s+[|—–-]\s+.*$/, '')
      // Drop trailing version suffixes such as "Sodium 0.6.13" or "Iris 1.8.0+mc1.21.5".
      .replace(TRAILING_VERSION_RE, '')
      .replace(/^["'«»`]+|["'«»`]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!line || line.length > 80) continue;
    const key = normalizeText(line);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    items.push(line);
    if (items.length >= MAX_LIST_ITEMS) break;
  }
  return items;
}

function clampCount(value, fallback = 8, min = 2, max = MAX_DESCRIPTION_MODS) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.max(min, Math.min(max, Math.round(number)));
}

function buildDescriptionPrompt({ description, gameVersion, loader, count = 8 }) {
  const limit = clampCount(count);
  const system = [
    'Ты — VivoAsst, локальный помощник лаунчера Minecraft.',
    'Твоя задача — подобрать реальные моды с Modrinth для сборки по описанию пользователя.',
    'Используй только существующие популярные моды Modrinth, совместимые с указанной версией Minecraft и загрузчиком.',
    'Названия модов пиши на английском и точно так, как они называются на Modrinth (например: Sodium, Iris, Create, JEI, Fabric API).',
    'Верни только валидный JSON без markdown и без пояснений.',
  ].join(' ');
  const user = [
    'Собери план модпака.',
    `Minecraft: ${gameVersion}`,
    `Загрузчик: ${loader === 'forge' ? 'Forge' : 'Fabric'}`,
    `Модов: до ${limit}`,
    'Описание сборки: ' + String(description || '').trim().slice(0, 1500),
    '',
    'Формат ответа:',
    '{"name":"Короткое название сборки на русском (до 32 символов)","mods":["Mod Name","..."],"queries":["поисковый запрос на английском","..."]}',
    'Поля mods и queries — массивы строк, по 3–8 элементов. Не добавляй другие поля и не используй markdown.',
  ].join('\n');
  return `<|im_start|>system\n${system}<|im_end|>\n<|im_start|>user\n${user}<|im_end|>\n<|im_start|>assistant\n`;
}

function cleanStringList(value, limit = 16, maxLength = 64) {
  if (!Array.isArray(value)) return [];
  const result = [];
  const seen = new Set();
  for (const item of value) {
    if (typeof item !== 'string' && typeof item !== 'number') continue;
    const text = String(item).replace(/\s+/g, ' ').trim().slice(0, maxLength);
    const key = normalizeText(text);
    if (!text || !key || seen.has(key)) continue;
    seen.add(key);
    result.push(text);
    if (result.length >= limit) break;
  }
  return result;
}

// Models sometimes wrap JSON in markdown fences or add a short preface. Pick
// the first JSON object and tolerate trailing text after it.
function extractJsonObject(text) {
  const source = String(text || '')
    .replace(/<\|im_end\|>|<\|endoftext\|>|<\/s>/gi, '')
    .trim();
  const start = source.indexOf('{');
  if (start < 0) return null;
  for (let end = source.lastIndexOf('}'); end > start; end = source.lastIndexOf('}', end - 1)) {
    try {
      return JSON.parse(source.slice(start, end + 1));
    } catch {}
  }
  return null;
}

function parsePlan(text) {
  const value = extractJsonObject(text);
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { name: '', mods: [], queries: [], valid: false };
  }
  const mods = cleanStringList(value.mods || value.mods_list || value.projects, 20, 60);
  const queries = cleanStringList(value.queries || value.search_queries || value.searches, 12, 80);
  const name = String(value.name || value.title || '').replace(/\s+/g, ' ').trim().slice(0, 48);
  return { name, mods, queries, valid: mods.length > 0 || queries.length > 0 };
}

const FALLBACK_THEMES = [
  { words: ['выживан', 'survival', 'исследов', 'приключ', 'adventure'], queries: ['optimization', 'exploration', 'backpacks', 'map'] },
  { words: ['техно', 'tech', 'фабрик', 'машин', 'автоматиз', 'индустр', 'create'], queries: ['create', 'tech', 'automation', 'machines'] },
  { words: ['маги', 'magic', 'заклинан', 'колдов'], queries: ['magic', 'spell', 'wizard', 'enchant'] },
  { words: ['оптимиз', 'производительн', 'fps', 'лаг', 'быстр', 'шустр'], queries: ['sodium', 'lithium', 'ferritecore', 'entityculling', 'immediatelyfast'] },
  { words: ['шейдер', 'shader', 'график', 'красив'], queries: ['iris', 'sodium'] },
  { words: ['строит', 'стройк', 'украш', 'мебел', 'декор', 'build'], queries: ['create', 'decoration', 'furniture', 'building'] },
  { words: ['бой', 'оружие', 'combat', 'битв', 'враг', 'моб'], queries: ['combat', 'weapons', 'mobs'] },
  { words: ['ферм', 'еда', 'кулинар', 'food', 'farm'], queries: ['food', 'farming', 'cooking'] },
  { words: ['инвентар', 'рюкзак', 'storage', 'сортиров', 'сундук'], queries: ['storage', 'backpacks', 'inventory'] },
  { words: ['карт', 'навигац', 'map', 'координат'], queries: ['map', 'minimap', 'waystones'] },
];

// Heuristics that decide whether a unified input is a mod list or a free-form
// description. Lists normally contain short Latin mod names or Modrinth URLs;
// descriptions use prose, punctuation and Russian sentence cues.
const PROSE_CUE_RU = /(?:^|[\s(«"'])(?:хочу|хочется|нужна|нужен|нужно|собери|собрать|сделай|добавь|сборк[ауиойе]?|модпак[ауи]?|описан\w*|пожалуйста|можешь|расскажи|объясни|почему|как\s|что\s+такое|давай|помоги|посоветуй|порекомендуй|хотел|хотела|чтобы|котор\w*|для\s+(?:выживан|игр|техно|маги|строит|автоматиз|сервер|друзей))(?=$|[\s,.:;!?)])/i;
const PROSE_CUE_EN = /(?:^|[\s(«"'])(?:i\s+want|i\s+need|i'd\s+like|please|modpack|help\s+me|how\s+to|what\s+is|what's|why\s+|can\s+you|could\s+you|would\s+you|recommend|tell\s+me|explain|make\s+(?:me\s+)?a|build\s+(?:me\s+)?a|create\s+a|add\s+a)(?=$|[\s,.:;!?)])/i;

function hasProseCue(value) {
  const text = normalizeText(value);
  return PROSE_CUE_RU.test(text) || PROSE_CUE_EN.test(text);
}

function lineLooksLikeModName(rawLine) {
  let line = String(rawLine || '').trim();
  if (!line || line.startsWith('#') || line.startsWith('//')) return false;
  line = line.replace(/^[-*\u2022\u00b7\u2013\u2014]+\s*/, '').replace(/^\d+\s*[.)\]:-]\s*/, '').trim();
  if (!line) return false;
  if (/modrinth\.com\/mod\/[a-z0-9][a-z0-9_-]*/i.test(line)) return true;
  // Version suffixes contain dots ("Sodium 0.6.13"); drop them before looking
  // for sentence punctuation.
  line = line.replace(TRAILING_VERSION_RE, '').replace(/\.jar$/i, '').trim();
  if (line.length > 64) return false;
  if (/[.!?;]/.test(line)) return false;
  // Russian lines are almost always prose rather than Modrinth project names.
  if (/[а-яё]/i.test(line)) return false;
  if (hasProseCue(line)) return false;
  const words = line.split(/\s+/).filter(Boolean);
  return words.length > 0 && words.length <= 5;
}

function detectInputMode(input) {
  const raw = String(input || '').trim();
  if (!raw) return 'description';
  const lines = raw.split(/\r?\n/).map((line) => line.trim()).filter((line) => line && !line.startsWith('#') && !line.startsWith('//'));
  if (!lines.length) return 'description';
  const candidates = lines.filter((line) => !/[:：]$/.test(line));
  const effective = candidates.length ? candidates : lines;
  const modLines = effective.filter(lineLooksLikeModName);
  if (effective.length >= 2 && modLines.length >= 2 && modLines.length / effective.length >= 0.7) {
    return 'list';
  }
  if (lines.length === 1) {
    const line = lines[0];
    if (/modrinth\.com\/mod\//i.test(line)) return 'list';
    const commaParts = line.split(/,(?![^()]*\))/).map((part) => part.trim()).filter(Boolean);
    if (commaParts.length >= 2 && commaParts.every((part) => lineLooksLikeModName(part))) return 'list';
    if (lineLooksLikeModName(line) && parseModList(line).length === 1) return 'list';
  }
  return 'description';
}

function sanitizeHistory(history, limit = 8) {
  const result = [];
  for (const item of Array.isArray(history) ? history : []) {
    const role = item?.role === 'assistant' ? 'assistant' : item?.role === 'user' ? 'user' : null;
    if (!role) continue;
    const content = String(item.content || '').replace(/\r/g, '').trim().slice(0, 1600);
    if (!content) continue;
    result.push({ role, content });
  }
  return result.slice(-limit);
}

function buildChatPrompt({ message, history = [], logContext = '', gameContext = '' }) {
  const system = [
    'Ты — Виво (VivoAsst), дружелюбный локальный ИИ-помощник лаунчера VibeLauncher для Minecraft.',
    'Отвечай на русском языке, понятно и по делу, без markdown-таблиц.',
    'Ты помогаешь с Minecraft: механики, версии, моды, Fabric и Forge, настройка, производительность, ошибки и краши.',
    'Если в сообщении или в переданных логах есть ошибка — назови вероятную причину и дай конкретные шаги исправления. Не выдумывай строки, которых нет в логах.',
    'Ты работаешь локально и не имеешь доступа в интернет; если не знаешь свежих новостей Minecraft, честно скажи об этом и опирайся на данные лаунчера ниже.',
    'Отвечай кратко: до 8 предложений или небольшой список.',
  ].join(' ');
  const context = [];
  if (gameContext) context.push(`Данные лаунчера: ${String(gameContext).slice(0, 700)}`);
  if (logContext) context.push(`Фрагмент логов (последние строки):\n${String(logContext).slice(-6500)}`);
  let prompt = `<|im_start|>system\n${system}${context.length ? `\n\n${context.join('\n\n')}` : ''}<|im_end|>\n`;
  for (const item of sanitizeHistory(history)) {
    prompt += `<|im_start|>${item.role}\n${item.content}<|im_end|>\n`;
  }
  prompt += `<|im_start|>user\n${String(message || '').replace(/\r/g, '').trim().slice(0, 4000)}<|im_end|>\n<|im_start|>assistant\n`;
  return prompt;
}

function cleanChatReply(text) {
  let value = String(text || '').replace(/\r\n/g, '\n');
  const marker = value.lastIndexOf('<|im_start|>assistant');
  if (marker >= 0) value = value.slice(marker + '<|im_start|>assistant'.length);
  return value
    .replace(/<\|im_end\|>[\s\S]*$/i, '')
    .replace(/<\|im_start\|>[\s\S]*$/i, '')
    .replace(/<\|endoftext\|>|<\/s>|\[end of text\]/gi, '')
    .replace(/<\|[^|>]{1,40}\|>/g, '')
    .trim();
}

function fallbackQueries(description) {
  const text = normalizeText(description);
  const result = [];
  for (const theme of FALLBACK_THEMES) {
    if (theme.words.some((word) => text.includes(word))) {
      for (const query of theme.queries) if (!result.includes(query)) result.push(query);
    }
  }
  if (!result.length) {
    result.push('optimization', 'exploration', 'storage');
  }
  return result.slice(0, 8);
}

function hitText(hit) {
  return normalizeText(`${hit?.slug || ''} ${hit?.title || ''}`);
}

function scoreHit(hit, query) {
  const q = normalizeText(query).replace(/\.jar$/i, '').trim();
  if (!q || !hit) return 0;
  const slug = normalizeText(hit.slug || '');
  const title = normalizeText(hit.title || '');
  const haystack = hitText(hit);
  const compact = q.replace(/[\s_-]+/g, '');
  let score = 0;
  if (slug === q || title === q || slug === compact || title === compact) score = 120;
  else if (slug.startsWith(q) || title.startsWith(q) || slug.startsWith(compact) || title.startsWith(compact)) score = 90;
  else if (slug.includes(compact) || title.includes(q) || haystack.includes(q)) score = 70;
  else {
    const queryTokens = tokens(query);
    const hitTokens = new Set(tokens(haystack));
    const matched = queryTokens.filter((token) => hitTokens.has(token)).length;
    if (matched && queryTokens.length) {
      score = 25 + Math.round((matched / queryTokens.length) * 35);
      if (matched === queryTokens.length) score += 8;
    }
  }
  if (!score) return 0;
  const downloads = Math.max(0, Number(hit.downloads) || 0);
  return score + Math.min(12, Math.log10(downloads + 1));
}

function pickBestHit(hits, query, { strict = false } = {}) {
  const list = Array.isArray(hits) ? hits : [];
  let best = null;
  let bestScore = 0;
  for (const hit of list) {
    const score = scoreHit(hit, query);
    if (score > bestScore) {
      best = hit;
      bestScore = score;
    }
  }
  if (!best) return null;
  // In strict (plain list) mode reject unrelated top hits: Modrinth still
  // returns something for almost any query string.
  if (strict && bestScore < 30) return null;
  return best;
}

function cleanBuildName(value, fallback = 'Сборка VivoAsst') {
  const name = String(value || '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/["«»`]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!name) return fallback;
  return name.length > 44 ? `${name.slice(0, 43).trim()}…` : name;
}

module.exports = {
  MODEL,
  RUNTIME_META,
  MAX_LIST_ITEMS,
  MAX_DESCRIPTION_MODS,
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
};

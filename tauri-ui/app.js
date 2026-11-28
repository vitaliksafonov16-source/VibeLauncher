const invoke = window.__TAURI__?.core?.invoke;
const $ = (id) => document.getElementById(id);
const THEMES = {
  forest: { name: 'Forest', note: 'тот самый зелёный', accent: '#94ca62', bg: '#151b12', surface: '#20281b', surface2: '#2a3423', line: '#3d4a34' },
  ocean: { name: 'Ocean', note: 'глубина и лёд', accent: '#58c7e8', bg: '#10181b', surface: '#152126', surface2: '#20343b', line: '#34525c' },
  amethyst: { name: 'Amethyst', note: 'фиолетовый вайб', accent: '#c08cff', bg: '#17131d', surface: '#1f1929', surface2: '#302540', line: '#4d3c61' },
  ember: { name: 'Ember', note: 'тёплый закат', accent: '#ff9a5c', bg: '#1d1511', surface: '#261b15', surface2: '#3b281d', line: '#5c4030' },
  sakura: { name: 'Sakura', note: 'розовый и мягкий', accent: '#f08fb0', bg: '#1d1418', surface: '#271a20', surface2: '#3c2630', line: '#5c3a48' },
  mono: { name: 'Mono', note: 'чёрно-белый', accent: '#d7d7c8', bg: '#161616', surface: '#1e1e1e', surface2: '#2d2d2d', line: '#474747' },
};
let state = null;
let selectedVersion = null;
let settings = { theme: 'forest', accent: '', glassMode: 'soft', memoryMb: 4096, gameDir: '' };
let page = 'home';
let running = false;
let launchLog = '';
let activeUser = null;
let authMode = 'login';

function toast(message) {
  const el = $('toast');
  el.textContent = message;
  el.classList.remove('hidden');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => el.classList.add('hidden'), 3200);
}

async function call(command, args = {}) {
  if (!invoke) throw new Error('Tauri API недоступен');
  return invoke(command, args);
}

function hex(value) {
  const v = String(value || '').replace('#', '');
  return /^[0-9a-f]{6}$/i.test(v) ? v : '94ca62';
}
function mix(a, b, amount) {
  const x = hex(a), y = hex(b);
  const out = [0, 2, 4].map((i) => Math.round(parseInt(x.slice(i, i + 2), 16) * (1 - amount) + parseInt(y.slice(i, i + 2), 16) * amount));
  return `#${out.map((n) => n.toString(16).padStart(2, '0')).join('')}`;
}
function applyTheme() {
  const theme = THEMES[settings.theme] || THEMES.forest;
  const accent = settings.accent || theme.accent;
  const root = document.documentElement.style;
  root.setProperty('--accent', accent);
  root.setProperty('--accent-bright', mix(accent, '#ffffff', 0.35));
  root.setProperty('--accent-dim', mix(accent, theme.bg, 0.35));
  root.setProperty('--accent-ink', mix(accent, '#000000', 0.7));
  root.setProperty('--bg', theme.bg);
  root.setProperty('--surface', theme.surface);
  root.setProperty('--surface2', theme.surface2);
  root.setProperty('--line', theme.line);
  root.setProperty('--sidebar', mix(theme.surface, '#000000', 0.2));
  root.setProperty('--deep', mix(theme.bg, '#000000', 0.42));
  root.setProperty('--text', mix(theme.line, '#ffffff', 0.82));
  root.setProperty('--soft', mix(theme.line, '#ffffff', 0.66));
  root.setProperty('--muted', mix(theme.line, theme.bg, 0.45));
  document.body.classList.toggle('glass', settings.glassMode !== 'off');
  document.body.dataset.glass = settings.glassMode || 'soft';
  document.querySelectorAll('#themeGrid .theme-card').forEach((card) => card.classList.toggle('active', card.dataset.theme === settings.theme));
}

function navigate(name) {
  page = name;
  document.querySelectorAll('.page').forEach((view) => view.classList.toggle('active', view.dataset.page === name));
  document.querySelectorAll('.nav').forEach((item) => item.classList.toggle('active', item.dataset.page === name));
  if (name === 'content') loadContent();
  if (name === 'skins') loadSkins();
  if (name === 'settings') fillSettings();
}

function makeCard(title, subtitle, tag, actions = []) {
  const card = document.createElement('article');
  card.className = 'build-card';
  card.innerHTML = `<span class="build-badge"></span><h3></h3><div class="meta"></div><div class="build-actions"></div>`;
  card.querySelector('.build-badge').textContent = tag || 'BUILD';
  card.querySelector('h3').textContent = title;
  card.querySelector('.meta').textContent = subtitle;
  for (const [label, fn] of actions) {
    const button = document.createElement('button');
    button.className = 'btn';
    button.textContent = label;
    button.addEventListener('click', fn);
    card.querySelector('.build-actions').append(button);
  }
  return card;
}

function render() {
  const versions = state?.versions || [];
  if (!selectedVersion || !versions.some((v) => v.id === selectedVersion)) {
    selectedVersion = (settings.lastVersionId && versions.some((v) => v.id === settings.lastVersionId))
      ? settings.lastVersionId
      : (versions.find((v) => v.installed)?.id || versions[0]?.id || null);
  }
  const current = versions.find((v) => v.id === selectedVersion);
  $('sideVersion').textContent = selectedVersion || '—';
  $('sideType').textContent = current ? `${current.type} · ${current.installed ? 'installed' : 'local'}` : 'нет выбранной';
  $('heroVersion').textContent = selectedVersion || '—';
  $('heroType').textContent = current?.type || '—';
  $('sideAccount').textContent = activeUser?.username || state?.accounts?.[0]?.username || 'Гость';
  $('sideAccountState').textContent = activeUser ? 'локальный аккаунт · онлайн' : (state?.accounts?.length ? 'нажми, чтобы войти' : 'нажми, чтобы создать');
  $('helloBtn').textContent = `Привет, ${activeUser?.username || state?.accounts?.[0]?.username || 'гость'}`;
  $('versionSelect').replaceChildren();
  for (const version of versions) {
    const option = document.createElement('option');
    option.value = version.id;
    option.textContent = `${version.id} · ${version.installed ? 'установлена' : 'локальная'}`;
    option.selected = version.id === selectedVersion;
    $('versionSelect').append(option);
  }
  $('buildStatus').textContent = current?.installed ? 'Установлена' : 'Не установлена';
  $('buildJava').textContent = 'Java —';
  $('buildRam').textContent = `RAM ${settings.memoryMb || 4096} МБ`;
  $('buildsGrid').replaceChildren();
  $('catalogList').replaceChildren();
  for (const version of versions) {
    $('buildsGrid').append(makeCard(version.id, `${version.type} · ${version.releaseTime || '—'}`, version.installed ? 'INSTALLED' : 'LOCAL', [
      ['Управление', () => toast('Alpha: управление сборкой будет на следующем этапе')],
    ]));
    const row = document.createElement('div');
    row.className = 'row';
    row.innerHTML = '<div><strong></strong><small></small></div><span class="tag"></span>';
    row.querySelector('strong').textContent = version.id;
    row.querySelector('small').textContent = `${version.type} · ${version.releaseTime || '—'}`;
    row.querySelector('.tag').textContent = version.installed ? 'INSTALLED' : 'LOCAL';
    row.addEventListener('click', () => { selectedVersion = version.id; render(); });
    $('catalogList').append(row);
  }
  if (!versions.length) {
    $('buildsGrid').innerHTML = '<div class="card"><b>Версии не найдены</b><p class="muted">Установи 4.0.0 и укажи её data через VIBE_DATA_DIR.</p></div>';
    $('catalogList').innerHTML = '<div class="card"><b>Локальных версий нет.</b><p class="muted">Tauri Alpha читает только существующие данные.</p></div>';
  }
  $('playBtn').disabled = !current?.installed || !(activeUser || state?.accounts?.length) || running;
  $('stopBtn').classList.toggle('hidden', !running);
  $('playBtn').classList.toggle('hidden', running);
  $('installBuild').disabled = !current || running;
  $('manageBuild').disabled = !current;
  if (running) {
    $('buildStatus').textContent = 'Minecraft запущен';
    $('progressFill').style.width = '100%';
    $('statusText').textContent = 'Minecraft запущен';
  } else if (current?.installed) {
    $('buildStatus').textContent = 'Установлена';
    $('progressFill').style.width = '100%';
    $('statusText').textContent = 'Rust core connected';
  }
  fillSettings();
}

function fillSettings() {
  $('gameDir').value = settings.gameDir || state?.gameDir || '';
  $('memoryMb').value = settings.memoryMb || 4096;
  $('glassMode').value = settings.glassMode || 'soft';
  $('accentColor').value = settings.accent || THEMES[settings.theme]?.accent || '#94ca62';
  $('themeGrid').replaceChildren();
  for (const [id, theme] of Object.entries(THEMES)) {
    const button = document.createElement('button');
    button.className = 'theme-card';
    button.dataset.theme = id;
    const swatch = document.createElement('span');
    swatch.className = 'theme-swatch';
    swatch.style.setProperty('--swatch-a', theme.accent);
    swatch.style.setProperty('--swatch-b', theme.surface2);
    const strong = document.createElement('strong');
    strong.textContent = theme.name;
    const small = document.createElement('small');
    small.textContent = theme.note;
    button.append(swatch, strong, small);
    button.addEventListener('click', () => {
      settings = { ...settings, theme: id, accent: '' };
      applyTheme();
      $('accentColor').value = theme.accent;
    });
    $('themeGrid').append(button);
  }
  applyTheme();
}

async function loadContent() {
  if (!selectedVersion || !state?.gameDir) return;
  try {
    const data = await call('instance_scan', { versionId: selectedVersion, gameDir: state.gameDir });
    $('contentPath').textContent = data.instancePath || '—';
    $('toggleMods').textContent = data.modsEnabled ? 'Выключить моды' : `Включить моды${data.modsOff?.count ? ` (${data.modsOff.count})` : ''}`;
    $('toggleMods').dataset.enabled = data.modsEnabled ? '1' : '0';
    if (!data.modsEnabled) $('statusText').textContent = 'Моды выключены — скин-мод не загрузится';
    $('contentStats').replaceChildren();
    $('contentFolders').replaceChildren();
    for (const [key, label] of [['mods', 'Моды'], ['shaderpacks', 'Шейдеры'], ['resourcepacks', 'Ресурспаки'], ['saves', 'Миры']]) {
      const info = data[key] || {};
      const card = makeCard(label, `${info.count || 0} файлов`, 'CONTENT', [['Открыть', () => call('open_path', { path: info.path }).catch((e) => toast(e.message))]]);
      $('contentStats').append(card);
      const row = document.createElement('div');
      row.className = 'row';
      row.innerHTML = '<div><strong></strong><small></small></div><span class="tag"></span>';
      row.querySelector('strong').textContent = label;
      row.querySelector('small').textContent = info.path || '—';
      row.querySelector('.tag').textContent = `${info.count || 0}`;
      $('contentFolders').append(row);
    }
  } catch (error) { toast(error.message); }
}

async function loadSkins() {
  try {
    const list = await call('skins_list', { root: state?.dataRoot });
    $('skinsGrid').replaceChildren();
    for (const skin of list) {
      $('skinsGrid').append(makeCard(skin.name, `${Math.round((skin.size || 0) / 1024)} КБ`, 'PNG', [
        ['Применить', async () => {
          try {
            const user = activeUser?.username || state?.accounts?.[0]?.username;
            if (!user) return toast('Сначала войди в аккаунт');
            await call('apply_skin', { root: state.dataRoot, versionId: selectedVersion, skin: skin.name, username: user });
            toast('Скин скопирован в CustomSkinLoader. Включи моды и запусти игру.');
          } catch (error) { toast(error.message || String(error)); }
        }],
      ]));
    }
    if (!list.length) $('skinsGrid').innerHTML = '<div class="card"><b>Скинов нет</b><p class="muted">Импорт скинов перенесём после аккаунтов.</p></div>';
  } catch (error) { toast(error.message); }
}

async function refresh() {
  try {
    state = await call('load_dashboard');
    const token = localStorage.getItem('vibe-token');
    if (token) {
      activeUser = await call('auth_session', { token });
      if (!activeUser) localStorage.removeItem('vibe-token');
    }
    settings = { ...settings, ...(state.settings || {}), gameDir: state.settings?.gameDir || state.gameDir || '' };
    settings.theme = settings.theme || 'forest';
    settings.glassMode = settings.glassMode || 'soft';
    $('statusText').textContent = 'Rust core connected';
    render();
  } catch (error) {
    $('statusText').textContent = error.message || String(error);
    toast(error.message || String(error));
  }
}

async function launchGame() {
  if (!selectedVersion) return toast('Сначала выбери версию');
  if (!state?.accounts?.length) return toast('Нет локального аккаунта. Сначала войди в 4.0.0.');
  if (!state?.versions?.find((v) => v.id === selectedVersion)?.installed) return toast('Версия не установлена');
  $('statusText').textContent = 'Запускаем Minecraft…';
  try {
    const result = await call('launch_game', { versionId: selectedVersion, gameDir: state.gameDir });
    running = true;
    launchLog = result.log || '';
    $('consoleBox').textContent = `[VibeLauncher Tauri] Minecraft ${result.versionId}\nJava: ${result.java}\nPID: ${result.pid}\nlog: ${result.log}\n\nЛог пишется в файл.`;
    render();
    pollLaunch();
  } catch (error) {
    $('statusText').textContent = 'Ошибка запуска';
    toast(error.message || String(error));
  }
}

let pollTimer;
async function pollLaunch() {
  clearTimeout(pollTimer);
  if (!running) return;
  try {
    const data = await call('launch_status');
    if (!data.running) {
      running = false;
      render();
      $('statusText').textContent = `Minecraft завершён${data.exitCode != null ? ` · код ${data.exitCode}` : ''}`;
      $('consoleBox').textContent += `\n\n[VibeLauncher Tauri] Игра завершена${data.exitCode != null ? `, код ${data.exitCode}` : ''}.`;
      return;
    }
  } catch {}
  pollTimer = setTimeout(pollLaunch, 1800);
}

async function stopGame() {
  try {
    await call('launch_stop');
    running = false;
    render();
    $('statusText').textContent = 'Minecraft остановлен';
  } catch (error) { toast(error.message || String(error)); }
}

async function saveSettings() {
  settings = {
    ...settings,
    gameDir: $('gameDir').value.trim(),
    memoryMb: Number($('memoryMb').value) || 4096,
    glassMode: $('glassMode').value,
    accent: $('accentColor').value,
  };
  try {
    await call('save_settings', { patch: settings });
    $('saveStatus').textContent = 'Сохранено';
    applyTheme();
    state = await call('load_dashboard');
    render();
    toast('Настройки сохранены');
  } catch (error) {
    $('saveStatus').textContent = error.message || String(error);
  }
}

async function searchModrinth() {
  const query = $('modrinthQuery').value.trim();
  if (!query) return;
  $('modrinthResults').innerHTML = '<div class="card">Ищем на Modrinth…</div>';
  try {
    const hits = await call('modrinth_search', { query });
    $('modrinthResults').replaceChildren();
    for (const hit of hits) {
      $('modrinthResults').append(makeCard(hit.title, `${hit.description}`, `${Math.round((hit.downloads || 0) / 1000)}K`, [
        ['Установить', async () => {
          try {
            const result = await call('modrinth_install', { projectId: hit.id, gameVersion: selectedVersion, gameDir: state.gameDir });
            toast(`Установлено: ${result.filename}`);
          } catch (error) { toast(error.message || String(error)); }
        }],
      ]));
    }
    if (!hits.length) $('modrinthResults').innerHTML = '<div class="card">Ничего не найдено.</div>';
  } catch (error) { toast(error.message || String(error)); }
}

async function checkUpdate() {
  try {
    const data = await call('check_update');
    $('updateStatus').textContent = `Последний стабильный релиз: ${data.tag} · ${data.name}`;
    if (data.url) await call('open_external', { url: data.url });
  } catch (error) { $('updateStatus').textContent = error.message || String(error); }
}

document.querySelectorAll('[data-page]').forEach((button) => button.addEventListener('click', () => navigate(button.dataset.page)));
$('versionSelect').addEventListener('change', (event) => {
  selectedVersion = event.target.value;
  settings = { ...settings, lastVersionId: selectedVersion };
  call('save_settings', { patch: { lastVersionId: selectedVersion } }).catch(() => {});
  render();
});
$('refreshBuilds').addEventListener('click', refresh);
$('refreshCatalog').addEventListener('click', refresh);
$('refreshContent').addEventListener('click', loadContent);
$('backupBtn').addEventListener('click', async () => {
  if (!selectedVersion || !state?.gameDir) return;
  try {
    $('backupBtn').disabled = true;
    const result = await call('backup_instance', { versionId: selectedVersion, gameDir: state.gameDir });
    toast(`Бэкап создан: ${result.name} (${Math.round((result.size || 0) / 1024 / 1024)} МБ)`);
  } catch (error) { toast(error.message || String(error)); }
  finally { $('backupBtn').disabled = false; }
});
$('toggleMods').addEventListener('click', async () => {
  const enabled = $('toggleMods').dataset.enabled !== '1';
  try {
    await call('toggle_mods', { versionId: selectedVersion, gameDir: state.gameDir, enabled });
    toast(enabled ? 'Моды включены' : 'Моды выключены');
    await loadContent();
  } catch (error) { toast(error.message || String(error)); }
});
$('refreshSkins').addEventListener('click', loadSkins);
$('modrinthSearch').addEventListener('click', searchModrinth);
$('modrinthQuery').addEventListener('keydown', (event) => { if (event.key === 'Enter') searchModrinth(); });
$('checkUpdate').addEventListener('click', checkUpdate);
$('refreshConsole').addEventListener('click', loadConsole);
$('saveSettings').addEventListener('click', saveSettings);
$('glassMode').addEventListener('change', () => { settings = { ...settings, glassMode: $('glassMode').value }; applyTheme(); });
$('accentColor').addEventListener('input', () => { settings = { ...settings, accent: $('accentColor').value }; applyTheme(); });
$('openData')?.addEventListener('click', () => call('open_path', { path: state?.dataRoot }).catch((e) => toast(e.message)));
$('playBtn').addEventListener('click', launchGame);
$('stopBtn').addEventListener('click', stopGame);
$('installBuild').addEventListener('click', () => toast('Alpha: установка Minecraft будет на этапе 3'));
$('manageBuild').addEventListener('click', () => navigate('builds'));

async function loadConsole() {
  $('consoleBox').textContent = `Rust core connected.\nData: ${state?.dataRoot || '—'}\nGame: ${state?.gameDir || '—'}\nVersions: ${state?.versions?.length || 0}\nAccounts: ${state?.accounts?.length || 0}\n\n${launchLog ? `Launch log: ${launchLog}\n\n` : ''}Alpha: установка версий и Modrinth будут следующими.`;
}

const COMMANDS = [
  ['Главная', 'home'], ['Мои сборки', 'builds'], ['Каталог', 'catalog'], ['Контент', 'content'],
  ['Скины', 'skins'], ['Modrinth', 'modrinth'], ['Настройки', 'settings'], ['Консоль', 'console'],
];
function buildPalette() {
  const list = $('commandList');
  list.replaceChildren();
  for (const [label, target] of COMMANDS) {
    const button = document.createElement('button');
    button.className = 'command-item';
    button.innerHTML = '<span></span><small>перейти</small>';
    button.firstChild.textContent = label;
    button.addEventListener('click', () => { navigate(target); $('commandPalette').classList.add('hidden'); });
    list.append(button);
  }
}
$('commandInput').addEventListener('input', () => {
  const query = $('commandInput').value.toLowerCase();
  document.querySelectorAll('.command-item').forEach((item) => { item.style.display = item.textContent.toLowerCase().includes(query) ? '' : 'none'; });
});
$('commandInput').addEventListener('keydown', (event) => {
  if (event.key === 'Escape') $('commandPalette').classList.add('hidden');
  if (event.key === 'Enter') document.querySelector('.command-item:not([style*="none"])')?.click();
});
$('commandPalette').addEventListener('click', (event) => { if (event.target === $('commandPalette')) $('commandPalette').classList.add('hidden'); });
function openAuth(register = false) {
  authMode = register ? 'register' : 'login';
  $('authTitle').textContent = register ? 'Регистрация' : 'Вход';
  $('authSubmit').textContent = register ? 'Создать аккаунт' : 'Войти';
  $('authSwitch').textContent = register ? 'У меня уже есть аккаунт' : 'Создать аккаунт';
  $('authError').textContent = '';
  $('authUsername').value = '';
  $('authPassword').value = '';
  $('authModal').classList.remove('hidden');
  $('authUsername').focus();
}
$('loginButton').addEventListener('click', async () => {
  if (activeUser) {
    if (!confirm(`Выйти из ${activeUser.username}?`)) return;
    const token = localStorage.getItem('vibe-token');
    if (token) await call('auth_logout', { token }).catch(() => {});
    localStorage.removeItem('vibe-token');
    activeUser = null;
    render();
    return;
  }
  openAuth(false);
});
$('authClose').addEventListener('click', () => $('authModal').classList.add('hidden'));
$('authSwitch').addEventListener('click', () => openAuth(authMode !== 'register'));
$('authSubmit').addEventListener('click', async () => {
  const username = $('authUsername').value.trim();
  const password = $('authPassword').value;
  $('authError').textContent = '';
  try {
    const result = await call(authMode === 'register' ? 'auth_register' : 'auth_login', { username, password });
    localStorage.setItem('vibe-token', result.token);
    activeUser = result.user;
    $('authModal').classList.add('hidden');
    state = await call('load_dashboard');
    render();
    toast(authMode === 'register' ? 'Аккаунт создан' : `С возвращением, ${activeUser.username}`);
  } catch (error) {
    $('authError').textContent = error.message || String(error);
  }
});
$('authPassword').addEventListener('keydown', (event) => { if (event.key === 'Enter') $('authSubmit').click(); });

document.addEventListener('keydown', (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault();
    $('commandPalette').classList.toggle('hidden');
    $('commandInput').value = '';
    buildPalette();
    $('commandInput').focus();
  }
});

$('onboardingSkip').addEventListener('click', () => { localStorage.setItem('vibe-tauri-onboarding', '1'); $('onboarding').classList.add('hidden'); });
$('onboardingNext').addEventListener('click', () => { localStorage.setItem('vibe-tauri-onboarding', '1'); $('onboarding').classList.add('hidden'); toast('Добро пожаловать в Tauri Alpha'); });

$('mpHide').addEventListener('click', () => { $('miniPlayer').classList.add('hidden-player'); $('mpShow').classList.add('visible'); });
$('mpShow').addEventListener('click', () => { $('miniPlayer').classList.remove('hidden-player'); $('mpShow').classList.remove('visible'); });
$('mpPlay').addEventListener('click', () => {
  const button = $('mpPlay');
  button.textContent = button.textContent === '▶' ? '❚❚' : '▶';
});
$('mpPrev').addEventListener('click', () => toast('Плеер: предыдущий трек'));
$('mpNext').addEventListener('click', () => toast('Плеер: следующий трек'));

document.querySelectorAll('[data-window]').forEach((button) => button.addEventListener('click', async () => {
  const current = window.__TAURI__?.window?.getCurrentWindow?.();
  if (!current) return;
  if (button.dataset.window === 'minimize') await current.minimize();
  if (button.dataset.window === 'close') await current.close();
}));

if (!localStorage.getItem('vibe-tauri-onboarding')) $('onboarding').classList.remove('hidden');
buildPalette();
refresh();

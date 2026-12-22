import { call, formatDate, vibe } from './api.js';
import { AuthView } from './auth.js';
import { LauncherStore } from './store.js';
import { HomeView } from './home.js';
import { CatalogView } from './catalog.js';
import { BuildsView } from './builds.js';
import { ContentView } from './content.js';
import { ModrinthView } from './modrinth.js';
import { VivoView } from './vivo.js';
import { SettingsView } from './settings.js';
import { LogsView } from './logs.js';
import { SkinView } from './skins.js';
import { MusicPlayer } from './player.js';
import { Onboarding } from './onboarding.js';
import { applyTheme } from './theme.js';
import { createHearts, setHearts } from './hearts.js';
import { renderPixelText } from './pixel.js';
import { initFx } from './fx.js';

const VIEW_CRUMBS = {
  home: ['Главная', 'Обзор'],
  builds: ['Главная', 'Мои сборки'],
  catalog: ['Главная', 'Каталог версий'],
  content: ['Главная', 'Контент'],
  skins: ['Главная', 'Скины'],
  modrinth: ['Главная', 'Modrinth'],
  vivo: ['Главная', 'VivoAsst'],
  console: ['Главная', 'Консоль'],
  settings: ['Главная', 'Настройки'],
};

function setCrumb(name) {
  const crumb = VIEW_CRUMBS[name] || VIEW_CRUMBS.home;
  const section = document.getElementById('crumbSection');
  const page = document.getElementById('crumbPage');
  if (section) section.textContent = crumb[0];
  if (page) page.textContent = crumb[1];
}

const $ = (id) => document.getElementById(id);
const bootScreen = $('bootScreen');
const bootHearts = $('bootHearts');
createHearts(bootHearts, 10, { small: false });

let bootValue = 0;
let bootTimer = null;
let welcomeTimer = null;
let toastTimer = null;

function setStatus(text) {
  $('statusText').textContent = String(text || 'Готово');
}

function notify(message, type = 'info') {
  const toast = $('toast');
  toast.textContent = String(message || '');
  toast.className = `toast${type === 'error' ? ' error' : type === 'warn' ? ' warn' : ''}`;
  toast.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.add('hidden'), type === 'error' ? 7000 : 4200);
}

function setBoot(percent, message = null) {
  bootValue = Math.max(bootValue, Math.min(100, Number(percent) || 0));
  setHearts(bootHearts, bootValue, { beating: bootValue < 100 });
  $('bootPercent').textContent = `${Math.round(bootValue)}%`;
  if (message) $('bootMessage').textContent = message;
}

function startBootPulse() {
  clearInterval(bootTimer);
  bootTimer = setInterval(() => {
    if (bootValue >= 88) return;
    setBoot(Math.min(88, bootValue + (bootValue < 35 ? 4 : 1.2)));
  }, 160);
}

function finishBoot() {
  clearInterval(bootTimer);
  setBoot(100, 'Готово');
  $('bootTitle').textContent = 'Приключение начинается';
  setTimeout(() => {
    bootScreen.classList.add('done');
    setTimeout(() => bootScreen.classList.add('hidden'), 520);
  }, 380);
}

function failBoot(error) {
  clearInterval(bootTimer);
  $('bootTitle').textContent = 'Не удалось запустить';
  $('bootMessage').textContent = error.message;
  notify(error.message, 'error');
}

let avatarKey = '';

function clearAccountAvatar() {
  const homeFace = $('homeAvatarFace');
  if (homeFace) homeFace.style.backgroundImage = '';
  for (const avatar of [$('accountAvatar'), $('railAvatar')]) {
    if (!avatar) continue;
    avatar.classList.remove('has-skin');
    const face = avatar.querySelector('.skin-head-face');
    if (face) face.style.backgroundImage = '';
  }
}

async function refreshAccountAvatar(state) {
  const user = state.user;
  const avatar = $('accountAvatar');
  const face = $('accountAvatarFace');
  if (!avatar || !face) return;
  if (!user) {
    avatarKey = '';
    clearAccountAvatar();
    return;
  }
  const key = `${user.id || user.username}:${state.selectedId || ''}`;
  if (key === avatarKey) return;
  avatarKey = key;
  try {
    const result = await call(vibe.skins.accountAvatar({ versionId: state.selectedId || '' }));
    if (key !== avatarKey) return;
    if (result?.skin?.image) {
      // Head front face lives at (8,8) in the 64-wide texture sheet. With an
      // 8x zoom the X offset is 1/7; legacy 64x32 sheets need 2/7 vertically.
      const legacy = result.skin.height > 0 && result.skin.height * 2 === result.skin.width;
      const position = `14.2857% ${legacy ? '28.5714%' : '14.2857%'}`;
      for (const id of ['accountAvatarFace', 'railAvatarFace', 'homeAvatarFace']) {
        const target = $(id);
        if (!target) continue;
        target.style.backgroundImage = `url("${result.skin.image}")`;
        target.style.backgroundPosition = position;
      }
      $('accountAvatar')?.classList.add('has-skin');
      $('railAvatar')?.classList.add('has-skin');
    } else {
      clearAccountAvatar();
    }
  } catch {
    clearAccountAvatar();
  }
}

function renderAccount(state) {
  const user = state.user;
  const microsoft = user?.provider === 'microsoft';
  const elyby = user?.provider === 'elyby' || user?.type === 'elyby';
  refreshAccountAvatar(state);
  $('accountName').textContent = user?.username || 'Гость';
  $('accountType').textContent = user
    ? microsoft ? 'Microsoft · Minecraft' : elyby ? 'Ely.by аккаунт' : 'локальный аккаунт'
    : 'не авторизован';
  $('homeNick').textContent = user?.username || 'гость';
  const railName = $('railAccountName');
  if (railName) railName.textContent = user?.username || 'Гость';
  const railType = $('railAccountType');
  if (railType) railType.textContent = user
    ? microsoft ? 'Microsoft · лицензия' : elyby ? 'Ely.by аккаунт' : 'локальный аккаунт'
    : 'не авторизован';
  $('settingsAccountName').textContent = user?.username || 'Гость';
  const settingsType = $('settingsAccountType');
  if (settingsType) settingsType.textContent = user
    ? microsoft ? 'Microsoft · лицензия проверена' : elyby ? 'Ely.by · authlib-injector' : 'VibeLauncher · offline'
    : 'не авторизован';
  const uuid = $('settingsAccountUuid');
  if (uuid) uuid.textContent = microsoft ? `UUID: ${user.uuid}` : '';
  $('logoutBtn').disabled = !user;
}

function showWelcome(user) {
  if (!user) return;
  const overlay = $('welcomeOverlay');
  const container = $('welcomePixel');
  const styles = getComputedStyle(document.documentElement);
  const accentBright = styles.getPropertyValue('--accent-bright').trim() || '#d8b4fe';
  const textColor = styles.getPropertyValue('--text').trim() || '#f5f2ff';
  const shadow = styles.getPropertyValue('--bg-deep').trim() || '#07040e';
  renderPixelText(container, [
    { text: 'привет ', color: accentBright },
    { text: `"${user.username}"`, color: textColor },
  ], { scale: 7, shadow });
  overlay.classList.remove('hidden', 'done');
  clearTimeout(welcomeTimer);
  welcomeTimer = setTimeout(() => hideWelcome(), 5600);
}

function hideWelcome() {
  const overlay = $('welcomeOverlay');
  if (!overlay || overlay.classList.contains('hidden')) return;
  overlay.classList.add('done');
  setTimeout(() => overlay.classList.add('hidden'), 520);
}

function openDialog({ eyebrow, title, body }) {
  $('dialogEyebrow').textContent = eyebrow || 'VIBELAUNCHER';
  $('dialogTitle').textContent = title || '';
  $('dialogBody').textContent = body || '';
  $('dialog').classList.remove('hidden');
}

let modalLoaderKey = '';

async function refreshModalLoader(versionId, installed) {
  const select = $('modalLoader');
  const button = $('modalSwitchLoader');
  if (!select || !button) return;
  button.disabled = !installed;
  if (!installed) return;
  const key = versionId;
  if (key === modalLoaderKey) return;
  try {
    const state = await call(vibe.loaders.state({ versionId }));
    if (key !== versionId) return;
    modalLoaderKey = key;
    select.value = state?.loader || 'vanilla';
  } catch {}
}

function updateVersionModal(state) {
  if ($('versionModal').classList.contains('hidden')) return;
  const entry = state.versions.find((version) => version.id === state.selectedId);
  if (!entry) return;  $('modalType').textContent = state.typeLabel || entry.typeLabel;
  $('modalId').textContent = entry.id;
  $('modalDate').textContent = `Опубликована ${formatDate(state.releaseTime || entry.releaseTime)}`;
  $('modalJava').textContent = state.javaMajor ? `Java ${state.javaMajor}+` : 'уточняется';
  const installed = state.status?.state === 'installed';
  $('modalStatus').textContent = installed ? 'Установлена' : state.status?.state === 'partial' ? 'Неполная' : 'Не установлена';
  $('modalInstalled').textContent = state.status?.installedAt ? formatDate(state.status.installedAt) : '—';
  refreshModalLoader(entry.id, installed);
  $('modalInstall').textContent = installed ? 'Переустановить' : 'Установить';
  $('modalInstall').disabled = state.busy || state.running;
  $('modalVerify').disabled = state.busy || state.running || state.status?.state === 'not-installed';
  $('modalPlay').disabled = !installed || state.busy || state.running || !state.user;
  $('modalPlay').classList.toggle('hidden', state.running);
  $('modalStop').classList.toggle('hidden', !state.running);
  setHearts($('modalHearts'), state.progress.percent || (installed ? 100 : 0), { beating: state.busy });
  $('modalProgressLabel').textContent = state.progress.message || (installed ? 'Готово к запуску' : 'Готово к установке');
  $('modalProgressPercent').textContent = `${Math.round(state.progress.percent || (installed ? 100 : 0))}%`;
}

function setupCommandPalette({ navigate, store, settingsView, notify }) {
  const overlay = document.getElementById('commandPalette');
  const input = document.getElementById('commandInput');
  const list = document.getElementById('commandList');
  const commands = [
    ['Главная', 'home', () => navigate('home')],
    ['Мои сборки', 'builds', () => navigate('builds')],
    ['Каталог версий', 'catalog', () => navigate('catalog')],
    ['Контент', 'content', () => navigate('content')],
    ['Скины', 'skins', () => navigate('skins')],
    ['Modrinth', 'modrinth', () => navigate('modrinth')],
    ['VivoAsst — ИИ-помощник', 'vivo', () => navigate('vivo')],
    ['Настройки', 'settings', () => navigate('settings')],
    ['Консоль', 'console', () => navigate('console')],
    ['Проверить обновление', 'update', async () => {
      const result = await call(vibe.update.check({ force: true }));
      notify(result.available ? `Доступна версия ${result.latest}` : 'Обновлений нет', 'info');
    }],
    ['Стекло: мягкое', 'glass', () => setGlass('soft')],
    ['Стекло: матовое', 'glass', () => setGlass('frosted')],
    ['Стекло: ультра', 'glass', () => setGlass('ultra')],
    ['Стекло: выключить', 'glass', () => setGlass('off')],
  ];
  async function setGlass(mode) {
    const saved = await store.saveSettings({ glassMode: mode, glass: mode !== 'off' });
    applyTheme(saved);
    settingsView?.apply(saved, store.get().appInfo);
    await call(vibe.window.setGlass({ mode })).catch(() => {});
    notify(`Стекло: ${mode}`, 'info');
  }
  let filtered = commands;
  let active = 0;
  function render() {
    list.replaceChildren();
    filtered.forEach(([label, hint, action], index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `command-item${index === active ? ' active' : ''}`;
      button.innerHTML = '<span></span><small></small>';
      button.firstChild.textContent = label;
      button.lastChild.textContent = hint;
      button.addEventListener('click', async () => { overlay.classList.add('hidden'); await action(); });
      list.append(button);
    });
  }
  function open() {
    overlay.classList.remove('hidden');
    input.value = '';
    filtered = commands;
    active = 0;
    render();
    input.focus();
  }
  function close() { overlay.classList.add('hidden'); }
  input.addEventListener('input', () => {
    const query = input.value.toLowerCase();
    filtered = commands.filter(([label]) => label.toLowerCase().includes(query));
    active = 0;
    render();
  });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') close();
    if (event.key === 'ArrowDown') { active = Math.min(filtered.length - 1, active + 1); render(); event.preventDefault(); }
    if (event.key === 'ArrowUp') { active = Math.max(0, active - 1); render(); event.preventDefault(); }
    if (event.key === 'Enter' && filtered[active]) { close(); filtered[active][2](); }
  });
  overlay.addEventListener('click', (event) => { if (event.target === overlay) close(); });
  document.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      if (overlay.classList.contains('hidden')) open(); else close();
    }
  });
}

function setupUpdater(store, notify) {
  let pending = null;
  const banner = document.getElementById('updateBanner');
  const show = (data) => {
    if (!data?.available) return;
    pending = data;
    document.getElementById('updateTitle').textContent = `Доступна версия ${data.latest}`;
    document.getElementById('updateNotes').textContent = data.notes || 'Нажми «Обновить», лаунчер скачает и запустит setup.';
    banner.classList.remove('hidden');
  };
  document.getElementById('updateDismiss')?.addEventListener('click', () => banner.classList.add('hidden'));
  document.getElementById('updateInstall')?.addEventListener('click', async () => {
    if (!pending) return;
    if (!window.confirm(`Обновить VibeLauncher до ${pending.latest}? Лаунчер закроется и запустит установщик.`)) return;
    try {
      notify('Скачиваем обновление…', 'info');
      await call(vibe.update.install({}));
    } catch (error) { notify(error.message, 'error'); }
  });
  vibe.update.onAvailable?.(show);
  setTimeout(async () => {
    try { show(await call(vibe.update.check({ force: false }))); } catch {}
  }, 9000);
}

async function boot() {
  startBootPulse();
  initFx();
  setBoot(6, 'Читаем настройки…');
  const store = new LauncherStore({ notify, onStatus: setStatus });
  let authView;
  let homeView;
  let catalogView;
  let buildsView;
  let contentView;
  let modrinthView;
  let vivoView;
  let settingsView;
  let logsView;
  let skinsView;

  const navigate = (name) => {
    const activeView = document.querySelector(`.view[data-view="${name}"]`);
    if (activeView && activeView.classList.contains('active')) {
      if (name === 'home') homeView?.show(store.get());
      return;
    }
    document.querySelectorAll('.view').forEach((view) => view.classList.toggle('active', view.dataset.view === name));
    document.querySelectorAll('.nav-item').forEach((item) => item.classList.toggle('active', item.dataset.nav === name));
    setCrumb(name);
    if (name === 'home') homeView?.show(store.get());
    if (name === 'console') logsView?.refresh();
    if (name === 'content') contentView?.show();
    if (name === 'builds') buildsView?.show();
    if (name === 'modrinth') modrinthView?.show();
    if (name === 'vivo') vivoView?.show();
    if (name === 'skins') skinsView?.show();
    if (name === 'settings') {
      settingsView?.apply(store.get().settings, store.get().appInfo);
      settingsView?.setAccount(store.get().user);
      settingsView?.setManifest(store.get());
    }
    if (name === 'catalog') catalogView?.show(store.get());
    $('statusText').textContent = name === 'catalog' ? 'Каталог версий' : 'Готово';
  };

  const globalSearch = document.getElementById('globalSearch');
  globalSearch?.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    const query = globalSearch.value.trim();
    const target = document.getElementById('modrinthSearch');
    navigate('modrinth');
    requestAnimationFrame(() => {
      if (target) target.value = query;
      document.getElementById('modrinthSearchBtn')?.click();
    });
  });

  const openVersionModal = () => {
    if (!store.get().selectedId) { navigate('catalog'); return; }
    $('versionModal').classList.remove('hidden');
    updateVersionModal(store.get());
  };
  const openContent = (type) => { navigate('content'); contentView?.show(type); };

  try {
    const info = await call(vibe.info());
    store.update({ appInfo: info });
    setBoot(22, 'Проверяем аккаунт…');
    const [session, settingsData] = await Promise.all([call(vibe.auth.session()), call(vibe.settings.get())]);
    store.update({ user: session.user, settings: settingsData.settings });
    applyTheme(settingsData.settings);
    setBoot(38, 'Загружаем версии Minecraft…');

    authView = new AuthView({
      onAuthenticated: (user, mode) => {
        store.setUser(user);
        renderAccount(store.get());
        settingsView.setAccount(user);
        skinsView?.setUser(user);
        showWelcome(user);
        setStatus(mode === 'register' ? 'Аккаунт создан' : mode === 'elyby' ? 'Вы вошли через Ely.by' : mode === 'microsoft' ? 'Вход Microsoft выполнен' : `Вы вошли как ${user.username}`);
        notify(mode === 'register' ? `Аккаунт ${user.username} создан` : mode === 'elyby' ? `Ely.by: ${user.username}` : mode === 'microsoft' ? `Minecraft: ${user.username}` : `Вы вошли как ${user.username}`, 'info');
      },
    });
    homeView = new HomeView(store, { openVersionModal, openDialog, navigate, openContent, notify });
    catalogView = new CatalogView(store, { openVersionModal, notify });
    buildsView = new BuildsView(store, { navigate, openVersionModal, notify });
    contentView = new ContentView({ notify, store });
    modrinthView = new ModrinthView({ store, notify });
    vivoView = new VivoView({ store, notify, navigate });
    const handleLogout = async () => {
      try {
        await call(vibe.auth.logout());
        store.setUser(null);
        renderAccount(store.get());
        settingsView.setAccount(null);
        skinsView?.setUser(null);
        authView.resetForLogout();
        authView.loadRecentSessions();
        setStatus('Выход выполнен');
        notify('Вы вышли из аккаунта', 'info');
      } catch (error) { notify(error.message, 'error'); }
    };
    document.getElementById('logoutBtn').addEventListener('click', handleLogout);
    settingsView = new SettingsView({
      notify,
      openContent,
      onLogout: handleLogout,
      onSaved: async (patch) => {
        const saved = await store.saveSettings(patch);
        settingsView.apply(saved, store.get().appInfo);
        await store.loadVersions({ preferred: store.get().selectedId });
        if (document.querySelector('[data-view="content"]').classList.contains('active')) contentView.refresh();
        return saved;
      },
      // Personalization (theme/accent/glass/motion) is saved instantly and must
      // not trigger a version list reload, so it uses a lighter path.
      onPersonalize: async (patch) => {
        const saved = await store.saveSettings(patch);
        applyTheme(saved);
        return saved;
      },
    });
    logsView = new LogsView({ notify });
    skinsView = new SkinView({ notify, user: store.get().user, store, onSkinChanged: () => { avatarKey = ''; renderAccount(store.get()); } });
    new MusicPlayer({ notify });
    store.onGameStarted = (result) => logsView.onLaunchStarted(result.logFile);
    store.subscribe((state) => {
      settingsView?.setManifest(state);
      updateVersionModal(state);
      renderAccount(state);
    });

    settingsView.apply(store.get().settings, store.get().appInfo);
    settingsView.setAccount(store.get().user);
    renderAccount(store.get());
    store.emit();
    setBoot(52, 'Подключаемся к Mojang…');

    try {
      await store.loadVersions({ preferred: store.get().settings.lastVersionId || null });
    } catch (error) {
      store.update({ versionsLoaded: true, warning: error.message });
      notify(error.message, 'error');
    }
    setBoot(82, 'Почти готово…');

    document.querySelectorAll('[data-nav]').forEach((item) => {
      item.addEventListener('click', () => navigate(item.dataset.nav));
    });
    document.querySelectorAll('[data-window]').forEach((button) => {
      button.addEventListener('click', async () => {
        const action = button.dataset.window;
        try {
          if (action === 'minimize') await vibe.window.minimize();
          else if (action === 'maximize') await vibe.window.maximize();
          else if (action === 'close') await vibe.window.close();
        } catch {}
      });
    });

    document.getElementById('modalInstall').addEventListener('click', () => store.install());
    document.getElementById('modalVerify').addEventListener('click', () => store.verify());
    document.getElementById('modalPlay').addEventListener('click', () => store.launch());
    document.getElementById('modalStop').addEventListener('click', () => store.stop());
    document.getElementById('modalSwitchLoader').addEventListener('click', async () => {
      const versionId = store.get().selectedId;
      const target = document.getElementById('modalLoader').value;
      if (!versionId) return;
      const button = document.getElementById('modalSwitchLoader');
      button.disabled = true;
      try {
        let result = await call(vibe.loaders.switch({ versionId, target }));
        if (result?.requiresConfirmation) {
          const names = (result.incompatible || []).map((mod) => `• ${mod.name} — ${mod.reason}`).join('\n');
          if (!window.confirm(`Для перехода на ${target.toUpperCase()} эти моды не подходят:\n\n${names}\n\nОни будут перемещены в mods.incompatible. Продолжить?`)) return;
          result = await call(vibe.loaders.switch({ versionId, target, acceptRemoval: true }));
        }
        if (!result) return;
        notify(`Загрузчик: ${target}. Перемещено модов: ${(result.moved || []).length}.`, 'info');
        modalLoaderKey = '';
        updateVersionModal(store.get());
      } catch (error) {
        notify(error.message, 'error');
      } finally {
        button.disabled = false;
      }
    });
    document.querySelectorAll('[data-close-modal]').forEach((element) => {
      element.addEventListener('click', () => {
        const target = element.dataset.closeModal;
        document.getElementById(`${target === 'dialog' ? 'dialog' : 'versionModal'}`).classList.add('hidden');
      });
    });
    document.getElementById('welcomeOverlay').addEventListener('click', hideWelcome);

    vibe.on('install:progress', (data) => store.onInstallProgress(data));
    vibe.on('auth:session-updated', (data) => {
      const user = data?.user;
      if (!user) return;
      store.setUser(user);
      renderAccount(store.get());
      settingsView?.setAccount(user);
      skinsView?.setUser(user);
      showWelcome(user);
      authView?.hide?.();
      authView?.loadRecentSessions?.();
      setStatus(`Вход Microsoft выполнен: ${user.username}`);
      notify(`Minecraft: ${user.username}`, 'info');
    });
    vibe.on('launch:progress', (data) => store.onLaunchProgress(data));
    vibe.on('launch:log', (data) => store.onLaunchLog(data));
    vibe.on('launch:exit', (data) => {
      store.onLaunchExit(data);
      logsView.refresh();
    });
    vibe.on('java:progress', (data) => {
      store.onJavaProgress(data);
      if (data?.message) setStatus(data.message);
    });
    vibe.on('app:log', (data) => {
      if (data?.level === 'error') setStatus(data.message);
    });

    $('titlebarBuild').textContent = `v${info.version} Express`;
    $('statusRight').textContent = `${info.name} · ${info.version} Express`;
    document.title = `${info.name} · ${info.version} Express`;

    if (!store.get().user) {
      setStatus('Войдите в аккаунт VibeLauncher');
      authView.show();
    } else {
      setStatus('Готово');
    }
    setBoot(100, 'Добро пожаловать');
    finishBoot();
    if (!store.get().settings.onboardingDone) {
      new Onboarding({
        settings: store.get().settings,
        onFinish: async (patch) => {
          const saved = await store.saveSettings(patch);
          settingsView.apply(saved, store.get().appInfo);
        },
      }).show();
    }
    vibe.ready();
    setupUpdater(store, notify);
    setupCommandPalette({ navigate, store, settingsView, notify });
  } catch (error) {
    failBoot(error);
    console.error(error);
  }

  // Keep references alive for event handlers and future view refreshes.
  window.__vibe = { store, authView, homeView, catalogView, buildsView, contentView, modrinthView, vivoView, settingsView, logsView, skinsView, navigate, openVersionModal, openContent };
}

document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  hideWelcome();
  document.getElementById('versionModal').classList.add('hidden');
  document.getElementById('dialog').classList.add('hidden');
});

boot();

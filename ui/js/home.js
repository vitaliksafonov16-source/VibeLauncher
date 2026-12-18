import { formatDate } from './api.js';
import { createHearts, setHearts } from './hearts.js';

const IDS = [
  'homeNick', 'homeBuildName', 'homeBuildMeta', 'heroVersion', 'heroVersionType',
  'homeStatusText', 'homeStatusDot', 'homeJavaRam', 'homeInstallBtn', 'homePlayBtn',
  'homeStopBtn', 'homeManageBtn', 'homeProgressLabel', 'homeProgressPercent',
  'homeProgressBytes', 'heroPlayBtn', 'railPlayBtn', 'railBuildName', 'railBuildMeta',
  'railBuildStatus', 'railBuildCount', 'railModCount', 'railJavaPill', 'railRamBar',
  'railRamLabel', 'railStatusLabel',
];

export class HomeView {
  constructor(store, { openVersionModal, openDialog, navigate, openContent, notify }) {
    this.store = store;
    this.notify = notify || (() => {});
    this.openVersionModal = openVersionModal;
    this.openDialog = openDialog;
    this.navigate = navigate;
    this.openContent = openContent;
    this.view = document.getElementById('view-home');
    this.el = {};
    for (const id of IDS) this.el[id] = document.getElementById(id);
    this.cache = new Map();
    this.dirty = true;
    this.hearts = document.getElementById('homeHearts');
    createHearts(this.hearts);
    this.bind();
    store.subscribe((state) => this.render(state));
  }

  bind() {
    const goCatalog = () => this.navigate('catalog');
    document.getElementById('homeSelectVersion').addEventListener('click', goCatalog);
    document.getElementById('activeBuildCard').addEventListener('click', goCatalog);
    document.getElementById('homeManageBtn').addEventListener('click', () => this.openVersionModal());
    document.getElementById('quickManage').addEventListener('click', () => this.openVersionModal());
    document.getElementById('homeInstallBtn').addEventListener('click', () => this.store.install());
    document.getElementById('homePlayBtn').addEventListener('click', () => this.store.launch());
    document.getElementById('homeStopBtn').addEventListener('click', () => this.store.stop());
    document.getElementById('quickSaves').addEventListener('click', () => this.openContent('saves'));
    document.getElementById('quickModrinth').addEventListener('click', () => this.navigate('modrinth'));
    document.getElementById('heroBrowseBtn').addEventListener('click', goCatalog);
    document.getElementById('heroPlayBtn').addEventListener('click', () => this.store.launch());
    document.getElementById('railPlayBtn').addEventListener('click', () => this.store.launch());
    document.getElementById('railBuildCard').addEventListener('click', () => this.openVersionModal());
    document.getElementById('railManageBtn').addEventListener('click', () => this.openVersionModal());
    document.getElementById('railSettingsBtn').addEventListener('click', () => this.navigate('settings'));
    document.getElementById('railLogout').addEventListener('click', () => document.getElementById('logoutBtn')?.click());
    document.getElementById('homeAccountBtn').addEventListener('click', () => {
      this.navigate('settings');
      requestAnimationFrame(() => document.querySelector('[data-settings="account"]')?.click());
    });
    document.getElementById('homeNotifications').addEventListener('click', () => {
      document.querySelector('.notify-dot')?.remove();
      this.openChangelog();
    });
    document.getElementById('quickNews').addEventListener('click', () => this.openChangelog());
    document.getElementById('newsBannerBtn').addEventListener('click', () => this.openChangelog());
  }

  openChangelog() {
    const info = this.store.get().appInfo;
    this.openDialog({
      eyebrow: 'ЧТО НОВОГО',
      title: `VibeLauncher ${info?.version || '5.1.0'} Express`,
      body: info?.changelog || 'Новый интерфейс, ускорение и обновлённый мини-плеер.',
    });
  }

  set(id, value) {
    if (this.cache.get(id) === value) return;
    this.cache.set(id, value);
    const element = this.el[id];
    if (element) element.textContent = value;
  }

  show(state = this.store.get()) {
    this.dirty = true;
    this.render(state);
  }

  render(state) {
    if (!this.view?.classList.contains('active')) { this.dirty = true; return; }
    const entry = state.versions.find((version) => version.id === state.selectedId);
    const selected = entry || state.details;
    const name = entry?.kind === 'build' ? (entry.name || entry.id) : (selected?.id || 'Версия не выбрана');
    const type = state.typeLabel || selected?.typeLabel || selected?.type || '—';
    const date = state.releaseTime || selected?.releaseTime;
    const isBuild = entry?.kind === 'build';
    const installed = state.status?.state === 'installed';
    const partial = state.status?.state === 'partial';
    const running = state.running;
    const busy = state.busy;
    const nickname = state.user?.username || 'гость';

    this.set('homeNick', nickname);
    this.set('homeBuildName', name);
    this.set('homeBuildMeta', selected
      ? isBuild
        ? `${type} · база Minecraft ${entry.baseVersion}${entry.loader ? ` · ${entry.loader}` : ''}`
        : `${type} · ${formatDate(date)}${state.status?.installedAt ? ` · установлена ${formatDate(state.status.installedAt)}` : ''}`
      : 'Откройте каталог версий');
    this.set('heroVersion', name);
    this.set('heroVersionType', selected ? `${type}${installed ? ' · готова' : ''}` : '—');
    document.getElementById('activeBuildName').textContent = name;
    document.getElementById('activeBuildMeta').textContent = selected
      ? isBuild
        ? `${type} · ${entry.loader || 'vanilla'} · Java ${state.javaMajor || '—'}`
        : `${type} · ${state.javaMajor ? `Java ${state.javaMajor}` : 'Java —'}`
      : 'Откройте каталог';
    document.getElementById('activeBuildDot').classList.toggle('ready', installed);

    const statusText = busy
      ? state.progress.message
      : running
        ? 'Minecraft запущен'
        : installed
          ? 'Готово к запуску'
          : partial
            ? 'Требуется восстановление'
            : selected ? 'Не установлена' : 'Выберите версию';
    this.set('homeStatusText', statusText);
    const dot = this.el.homeStatusDot;
    const dotClass = `status-dot${busy ? ' busy' : installed ? ' ok' : partial ? ' warn' : ''}`;
    if (dot && dot.className !== dotClass) dot.className = dotClass;
    this.set('homeJavaRam', `Java ${state.javaMajor || '—'} · RAM ${Math.round((state.settings?.memoryMb || 4096) / 1024 * 10) / 10} ГБ`);

    const installBtn = this.el.homeInstallBtn;
    installBtn.disabled = !selected || busy || running;
    const installLabel = installed ? 'Переустановить' : partial ? 'Восстановить' : 'Установить';
    if (installBtn.textContent !== installLabel) installBtn.textContent = installLabel;
    installBtn.classList.toggle('hidden', running);
    const playEnabled = installed && !busy && !running && Boolean(state.user);
    for (const id of ['homePlayBtn', 'heroPlayBtn', 'railPlayBtn']) {
      const button = this.el[id];
      if (button) button.disabled = !playEnabled;
    }
    const stopBtn = this.el.homeStopBtn;
    stopBtn.classList.toggle('hidden', !running);
    this.el.homeManageBtn.disabled = !selected || running;
    this.el.homePlayBtn.classList.toggle('hidden', running);

    this.set('homeProgressLabel', state.progress.message || (installed ? 'Готово к запуску' : 'Готово к установке'));
    this.set('homeProgressPercent', `${Math.round(state.progress.percent || (installed ? 100 : 0))}%`);
    this.set('homeProgressBytes', state.progress.bytesLabel || '');
    setHearts(this.hearts, state.progress.percent || (installed ? 100 : 0), { beating: busy });

    this.set('railBuildName', name);
    this.set('railBuildMeta', selected ? `${type} · Java ${state.javaMajor || '—'}` : 'Откройте каталог версий');
    this.set('railBuildStatus', running ? 'запущена' : installed ? 'готова' : partial ? 'неполная' : 'не готова');
    this.set('railJavaPill', `Java ${state.javaMajor || '—'}`);
    const memoryGb = Math.round((state.settings?.memoryMb || 4096) / 1024 * 10) / 10;
    this.set('railRamLabel', `${memoryGb} ГБ`);
    this.set('railStatusLabel', running ? 'В игре' : busy ? 'Занято' : 'Готово');
    const ramBar = this.el.railRamBar;
    if (ramBar) ramBar.style.width = `${Math.min(100, Math.max(8, (memoryGb / 16) * 100))}%`;
    this.set('railBuildCount', String(state.installedIds?.size || 0));
    this.set('railModCount', selected ? (state.installedIds?.has(selected.id) ? '—' : '0') : '—');

    this.dirty = false;
  }
}

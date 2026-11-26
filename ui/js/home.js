import { formatDate } from './api.js';
import { createHearts, setHearts } from './hearts.js';

export class HomeView {
  constructor(store, { openVersionModal, openDialog, navigate, openContent }) {
    this.store = store;
    this.openVersionModal = openVersionModal;
    this.openDialog = openDialog;
    this.navigate = navigate;
    this.openContent = openContent;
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
    document.getElementById('quickNews').addEventListener('click', () => {
      const info = this.store.get().appInfo;
      this.openDialog({
        eyebrow: 'ЧТО НОВОГО',
        title: `VibeLauncher ${info?.version || '2.0.0'}`,
        body: info?.changelog || 'Новый интерфейс, анимации и ускоренная загрузка версий.',
      });
    });
  }

  render(state) {
    const entry = state.versions.find((version) => version.id === state.selectedId);
    const selected = entry || state.details;
    const name = selected?.id || 'Версия не выбрана';
    const type = state.typeLabel || selected?.typeLabel || selected?.type || '—';
    const date = state.releaseTime || selected?.releaseTime;
    const installed = state.status?.state === 'installed';
    const partial = state.status?.state === 'partial';
    const running = state.running;
    const busy = state.busy;

    document.getElementById('homeNick').textContent = state.user?.username || 'гость';
    document.getElementById('homeBuildName').textContent = name;
    document.getElementById('homeBuildMeta').textContent = selected
      ? `${type} · ${formatDate(date)}${state.status?.installedAt ? ` · установлена ${formatDate(state.status.installedAt)}` : ''}`
      : 'Откройте каталог версий';
    document.getElementById('heroVersion').textContent = name;
    document.getElementById('heroVersionType').textContent = selected ? `${type}${installed ? ' · готова' : ''}` : '—';
    document.getElementById('activeBuildName').textContent = name;
    document.getElementById('activeBuildMeta').textContent = selected ? `${type} · ${state.javaMajor ? `Java ${state.javaMajor}` : 'Java —'}` : 'Откройте каталог';
    document.getElementById('activeBuildDot').classList.toggle('ready', installed);

    document.getElementById('homeStatusText').textContent = busy
      ? state.progress.message
      : running
        ? 'Minecraft запущен'
        : installed
          ? 'Готово к запуску'
          : partial
            ? 'Требуется восстановление'
            : selected ? 'Не установлена' : 'Выберите версию';
    const dot = document.getElementById('homeStatusDot');
    dot.className = `status-dot${busy ? ' busy' : installed ? ' ok' : partial ? ' warn' : ''}`;
    document.getElementById('homeJavaRam').textContent = `Java ${state.javaMajor || '—'} · RAM ${Math.round((state.settings?.memoryMb || 4096) / 1024 * 10) / 10} ГБ`;

    const installBtn = document.getElementById('homeInstallBtn');
    installBtn.disabled = !selected || busy || running;
    installBtn.textContent = installed ? 'Переустановить' : partial ? 'Восстановить' : 'Установить';
    installBtn.classList.toggle('hidden', running);
    const playBtn = document.getElementById('homePlayBtn');
    playBtn.disabled = !installed || busy || running || !state.user;
    const stopBtn = document.getElementById('homeStopBtn');
    stopBtn.classList.toggle('hidden', !running);
    document.getElementById('homeManageBtn').disabled = !selected || running;
    document.getElementById('homePlayBtn').classList.toggle('hidden', running);

    document.getElementById('homeProgressLabel').textContent = state.progress.message || (installed ? 'Готово к запуску' : 'Готово к установке');
    document.getElementById('homeProgressPercent').textContent = `${Math.round(state.progress.percent || (installed ? 100 : 0))}%`;
    document.getElementById('homeProgressBytes').textContent = state.progress.bytesLabel || '';
    setHearts(this.hearts, state.progress.percent || (installed ? 100 : 0), { beating: busy });
  }
}

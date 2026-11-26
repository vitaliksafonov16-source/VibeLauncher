import { call, vibe } from './api.js';

function initialProgress() {
  return { message: 'Готово', percent: 0, bytesLabel: '', stage: 'idle' };
}

export class LauncherStore {
  constructor({ notify, onStatus } = {}) {
    this.notify = notify || (() => {});
    this.onStatus = onStatus || (() => {});
    this.listeners = new Set();
    this.state = {
      appInfo: null,
      user: null,
      settings: null,
      versions: [],
      latest: { release: null, snapshot: null },
      installedIds: new Set(),
      selectedId: null,
      details: null,
      status: null,
      javaMajor: null,
      typeLabel: '',
      releaseTime: null,
      busy: false,
      running: false,
      progress: initialProgress(),
      versionsLoaded: false,
      versionSource: 'none',
      versionFetchedAt: null,
      warning: null,
      selectSeq: 0,
    };
    this.onGameStarted = null;
  }

  get() { return this.state; }

  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  emit() {
    for (const listener of [...this.listeners]) {
      try { listener(this.state); } catch (error) { console.error(error); }
    }
  }

  update(patch) {
    Object.assign(this.state, patch);
    this.emit();
  }

  setUser(user) {
    this.state.user = user;
    this.emit();
  }

  async bootstrap() {
    const [info, session, settingsData] = await Promise.all([
      call(vibe.info()),
      call(vibe.auth.session()),
      call(vibe.settings.get()),
    ]);
    this.state.appInfo = info;
    this.state.user = session.user;
    this.state.settings = settingsData.settings;
    this.emit();
    await this.loadVersions({ preferred: this.state.settings.lastVersionId });
    return this.state;
  }

  async loadVersions({ force = false, preferred = null } = {}) {
    const data = await call(vibe.versions.list({ force }));
    const selected = this.state.selectedId;
    this.state.versions = data.versions || [];
    this.state.latest = data.latest || { release: null, snapshot: null };
    this.state.installedIds = new Set(data.installedIds || []);
    this.state.versionsLoaded = true;
    this.state.versionSource = data.source || 'cache';
    this.state.versionFetchedAt = data.fetchedAt || null;
    this.state.warning = data.warning || null;
    let wanted = preferred || selected || this.state.latest.release || this.state.versions[0]?.id;
    if (wanted && !this.state.versions.some((version) => version.id === wanted)) wanted = this.state.versions[0]?.id || null;
    this.emit();
    if (wanted) this.selectVersion(wanted);
    return data;
  }

  async selectVersion(versionId) {
    if (!versionId) return;
    const entry = this.state.versions.find((version) => version.id === versionId);
    if (!entry) return;
    const seq = ++this.state.selectSeq;
    this.state.selectedId = versionId;
    this.state.details = { id: entry.id, type: entry.type, releaseTime: entry.releaseTime };
    this.state.status = null;
    this.state.javaMajor = null;
    this.state.typeLabel = entry.typeLabel;
    this.state.releaseTime = entry.releaseTime;
    this.emit();
    vibe.settings.save({ lastVersionId: versionId }).catch(() => {});

    // Fast path: installation status is a local disk lookup.
    try {
      const status = await call(vibe.versions.status({ versionId }));
      if (seq !== this.state.selectSeq) return;
      this.state.status = status;
      this.emit();
    } catch {}

    // Metadata can require one network request; do not block the list on it.
    try {
      const data = await call(vibe.versions.details({ versionId }));
      if (seq !== this.state.selectSeq) return;
      this.state.details = data.details;
      this.state.status = data.status || this.state.status;
      this.state.javaMajor = data.javaMajor;
      this.state.typeLabel = data.typeLabel || this.state.typeLabel;
      this.state.releaseTime = data.releaseTime || this.state.releaseTime;
      this.emit();
    } catch (error) {
      if (seq !== this.state.selectSeq) return;
      this.state.warning = error.message;
      this.emit();
    }
  }

  async install() {
    const { selectedId, busy, running } = this.state;
    if (!selectedId || busy || running) return false;
    this.state.busy = true;
    this.state.progress = { stage: 'planning', message: 'Подготовка установки…', percent: 0, bytesLabel: '' };
    this.state.status = this.state.status || { state: 'installing' };
    this.emit();
    try {
      const result = await call(vibe.install.start({ versionId: selectedId, force: this.state.status?.state === 'installed' }));
      this.state.busy = false;
      this.state.status = result.status || { state: 'installed' };
      if (this.state.status.state === 'installed') this.state.installedIds.add(selectedId);
      this.state.progress = { stage: 'done', message: 'Установка завершена', percent: 100, bytesLabel: '' };
      this.emit();
      this.notify(`${selectedId} готова к запуску`, 'info');
      this.onStatus(`Установлена ${selectedId}`);
      return true;
    } catch (error) {
      this.state.busy = false;
      this.state.progress = { stage: 'error', message: error.message, percent: 100, bytesLabel: '' };
      this.emit();
      this.notify(error.message, 'error');
      return false;
    }
  }

  async verify() {
    const { selectedId, busy, running } = this.state;
    if (!selectedId || busy || running) return;
    this.state.busy = true;
    this.state.progress = { stage: 'verify', message: 'Проверка целостности…', percent: 0, bytesLabel: '' };
    this.emit();
    try {
      const result = await call(vibe.install.verify({ versionId: selectedId }));
      this.state.busy = false;
      this.state.progress = { stage: 'done', message: result.ok ? 'Проверка пройдена' : `Найдено проблем: ${result.issues.length}`, percent: 100, bytesLabel: '' };
      this.emit();
      if (result.ok) this.notify('Все файлы на месте, SHA-1 совпадает', 'info');
      else this.notify(`Найдено проблем: ${result.issues.length}. Нажмите «Установить» для восстановления.`, 'warn');
      return result;
    } catch (error) {
      this.state.busy = false;
      this.state.progress = { stage: 'error', message: error.message, percent: 100, bytesLabel: '' };
      this.emit();
      this.notify(error.message, 'error');
    }
  }

  async launch() {
    const { selectedId, busy, running, status, user } = this.state;
    if (!selectedId || busy || running || !user) return false;
    if (status?.state !== 'installed') {
      this.notify('Сначала установите выбранную версию', 'warn');
      return false;
    }
    this.state.busy = true;
    this.state.progress = { stage: 'java', message: 'Поиск Java…', percent: 0, bytesLabel: '' };
    this.emit();
    try {
      const result = await call(vibe.launch.start({ versionId: selectedId }));
      this.state.busy = false;
      this.state.running = true;
      this.state.progress = { stage: 'running', message: `Minecraft ${selectedId} запущен`, percent: 100, bytesLabel: '' };
      this.emit();
      this.notify(`Minecraft ${selectedId} запущен`, 'info');
      this.onStatus(`Minecraft ${selectedId} запущен`);
      this.onGameStarted?.(result);
      return true;
    } catch (error) {
      this.state.busy = false;
      this.state.progress = { stage: 'error', message: error.message, percent: 0, bytesLabel: '' };
      this.emit();
      this.notify(error.message, 'error');
      return false;
    }
  }

  async stop() {
    try {
      await call(vibe.launch.stop());
      this.onStatus('Остановка Minecraft…');
    } catch (error) {
      this.notify(error.message, 'error');
    }
  }

  onInstallProgress(data) {
    if (data.versionId !== this.state.selectedId) return;
    this.state.progress = {
      stage: data.stage,
      message: data.message || 'Установка…',
      percent: data.percent || 0,
      bytesLabel: data.bytesLabel || '',
    };
    this.emit();
  }

  onJavaProgress(data) {
    if (!this.state.busy) return;
    this.state.progress = {
      stage: 'java',
      message: data.message || 'Подготовка Java…',
      percent: data.percent || 0,
      bytesLabel: data.bytesLabel || '',
    };
    this.emit();
  }

  onLaunchProgress(data) {
    if (data.versionId && data.versionId !== this.state.selectedId) return;
    this.state.progress = {
      stage: data.stage,
      message: data.message || 'Запуск…',
      percent: data.percent || 0,
      bytesLabel: data.bytesLabel || '',
    };
    this.emit();
  }

  onLaunchLog(data) {
    if (!this.state.running) return;
    const line = String(data.text || '').trim().split(/\r?\n/).filter(Boolean).pop();
    if (line) this.onStatus(line.slice(0, 160));
  }

  onLaunchExit(data) {
    this.state.running = false;
    this.state.busy = false;
    this.state.progress = {
      stage: data.code === 0 ? 'done' : 'error',
      message: data.code === 0 ? 'Minecraft завершил работу' : `Minecraft завершился с кодом ${data.code}`,
      percent: 100,
      bytesLabel: '',
    };
    this.emit();
    this.onStatus(data.code === 0 ? 'Игра закрыта' : `Ошибка запуска, код ${data.code}`);
    if (data.code !== 0) this.notify(`Minecraft завершился с кодом ${data.code}. Лог: ${data.logFile}`, 'error');
  }

  async saveSettings(patch) {
    const data = await call(vibe.settings.save(patch));
    this.state.settings = data.settings;
    this.emit();
    return data.settings;
  }

  async scanContent() {
    return call(vibe.content.scan());
  }
}

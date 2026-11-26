import { call, debounce, formatDate, formatDateTime, vibe } from './api.js';

const STATUS_LABELS = {
  installed: { text: 'Установлена', cls: 'good' },
  partial: { text: 'Неполная', cls: 'warn' },
  'not-installed': { text: 'Не установлена', cls: '' },
};

export class PlayView {
  constructor({ notify, setStatus }) {
    this.notify = notify;
    this.setStatus = setStatus;
    this.versions = [];
    this.installedIds = new Set();
    this.latest = { release: null, snapshot: null };
    this.filtered = [];
    this.selectedId = null;
    this.details = null;
    this.status = null;
    this.user = null;
    this.busy = false;
    this.running = false;
    this.requestSeq = 0;

    this.versionList = document.getElementById('versionList');
    this.search = document.getElementById('versionSearch');
    this.typeFilter = document.getElementById('versionType');
    this.count = document.getElementById('versionCount');
    this.manifestMeta = document.getElementById('manifestMeta');
    this.refreshBtn = document.getElementById('refreshVersions');
    this.latestBtn = document.getElementById('selectLatest');
    this.emptyState = document.getElementById('emptyState');
    this.detailsEl = document.getElementById('versionDetails');
    this.detailType = document.getElementById('detailType');
    this.detailId = document.getElementById('detailId');
    this.detailDate = document.getElementById('detailDate');
    this.detailBadges = document.getElementById('detailBadges');
    this.factType = document.getElementById('factType');
    this.factJava = document.getElementById('factJava');
    this.factStatus = document.getElementById('factStatus');
    this.factInstalled = document.getElementById('factInstalled');
    this.installBtn = document.getElementById('installBtn');
    this.verifyBtn = document.getElementById('verifyBtn');
    this.launchBtn = document.getElementById('launchBtn');
    this.stopBtn = document.getElementById('stopBtn');
    this.progressLabel = document.getElementById('progressLabel');
    this.progressPercent = document.getElementById('progressPercent');
    this.progressBar = document.getElementById('progressBar');
    this.progressBytes = document.getElementById('progressBytes');
    this.launchInfo = document.getElementById('launchInfo');
  }

  init() {
    this.search.addEventListener('input', debounce(() => this.renderList(), 80));
    this.typeFilter.addEventListener('change', () => this.renderList());
    this.refreshBtn.addEventListener('click', () => this.loadVersions({ force: true }));
    this.latestBtn.addEventListener('click', () => {
      if (this.latest.release) this.selectVersion(this.latest.release);
    });
    this.versionList.addEventListener('click', (event) => {
      const row = event.target.closest('.version-row');
      if (row?.dataset.id) this.selectVersion(row.dataset.id);
    });
    this.installBtn.addEventListener('click', () => this.install());
    this.verifyBtn.addEventListener('click', () => this.verify());
    this.launchBtn.addEventListener('click', () => this.launch());
    this.stopBtn.addEventListener('click', () => this.stop());
  }

  setUser(user) {
    this.user = user;
    this.updateButtons();
  }

  async loadVersions({ force = false, preferred = null } = {}) {
    this.refreshBtn.disabled = true;
    this.manifestMeta.textContent = force ? 'Обновление из Mojang…' : 'Загрузка списка…';
    try {
      const data = await call(vibe.versions.list({ force }));
      this.versions = data.versions || [];
      this.latest = data.latest || { release: null, snapshot: null };
      this.installedIds = new Set(data.installedIds || []);
      this.manifestMeta.textContent = `${this.versions.length} версий · ${formatDateTime(data.fetchedAt)}${data.source === 'cache' ? ' · кэш' : ''}`;
      if (data.warning) this.notify(data.warning, 'warn');
      this.renderList();
      const wanted = preferred || this.selectedId || this.latest.release || this.versions[0]?.id;
      if (wanted) await this.selectVersion(wanted);
    } catch (error) {
      this.manifestMeta.textContent = 'Не удалось загрузить список';
      this.notify(error.message, 'error');
      this.setStatus(error.message);
    } finally {
      this.refreshBtn.disabled = false;
    }
  }

  renderList() {
    const query = this.search.value.trim().toLowerCase();
    const type = this.typeFilter.value;
    this.filtered = this.versions.filter((version) => {
      if (type !== 'all' && version.type !== type) return false;
      if (query && !version.id.toLowerCase().includes(query)) return false;
      return true;
    });
    this.count.textContent = `${this.filtered.length} из ${this.versions.length}`;
    const fragment = document.createDocumentFragment();
    for (const version of this.filtered) {
      const row = document.createElement('div');
      row.className = `version-row${version.id === this.selectedId ? ' selected' : ''}${version.latestRelease ? ' latest' : ''}`;
      row.dataset.id = version.id;
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', version.id === this.selectedId ? 'true' : 'false');

      const main = document.createElement('div');
      const name = document.createElement('div');
      name.className = 'vid';
      name.textContent = version.id;
      if (this.installedIds.has(version.id)) {
        const status = document.createElement('span');
        status.className = 'vstatus';
        status.textContent = '●';
        status.title = 'Версия установлена';
        name.append(status);
      }
      const sub = document.createElement('div');
      sub.className = 'vsub';
      sub.textContent = `${version.typeLabel} · ${formatDate(version.releaseTime)}`;
      main.append(name, sub);

      const tag = document.createElement('span');
      tag.className = 'vtag';
      tag.textContent = version.latestRelease ? 'LATEST' : version.latestSnapshot ? 'SNAP' : version.typeLabel;
      row.append(main, tag);
      fragment.append(row);
    }
    this.versionList.replaceChildren(fragment);
  }

  async selectVersion(versionId) {
    this.selectedId = versionId;
    this.details = null;
    this.status = null;
    this.renderList();
    this.emptyState.classList.add('hidden');
    this.detailsEl.classList.remove('hidden');
    this.detailId.textContent = versionId;
    this.detailType.textContent = 'Загрузка…';
    this.detailDate.textContent = '';
    this.detailBadges.replaceChildren();
    this.factType.textContent = '—';
    this.factJava.textContent = '—';
    this.factStatus.textContent = '—';
    this.factInstalled.textContent = '—';
    this.installBtn.disabled = true;
    this.verifyBtn.disabled = true;
    this.launchBtn.disabled = true;
    this.hideInfo();
    this.setProgress({ message: 'Получение метаданных версии…', percent: 0 });

    const seq = ++this.requestSeq;
    try {
      const data = await call(vibe.versions.details({ versionId }));
      if (seq !== this.requestSeq) return;
      this.details = data.details;
      this.status = data.status;
      this.typeLabel = data.typeLabel;
      this.javaMajor = data.javaMajor;
      this.installedJava = data.installedJava;
      this.renderDetails();
      vibe.settings.save({ lastVersionId: versionId }).catch(() => {});
    } catch (error) {
      if (seq !== this.requestSeq) return;
      this.detailType.textContent = 'Ошибка';
      this.factStatus.textContent = 'Не удалось загрузить';
      this.showInfo(error.message, true);
      this.notify(error.message, 'error');
      this.setProgress({ message: 'Ошибка загрузки метаданных', percent: 0 });
    }
  }

  renderDetails() {
    if (!this.details) return;
    this.detailType.textContent = this.typeLabel || this.details.type;
    this.detailId.textContent = this.details.id;
    this.detailDate.textContent = `Опубликована ${formatDate(this.details.releaseTime)}`;
    this.detailBadges.replaceChildren();

    const badges = [];
    if (this.details.id === this.latest.release) badges.push(['Последний релиз', 'accent']);
    if (this.details.id === this.latest.snapshot) badges.push(['Последний снапшот', 'accent']);
    if (this.status?.state === 'installed') badges.push(['Установлена', 'good']);
    if (this.status?.state === 'partial') badges.push(['Требует восстановления', 'warn']);
    if (this.details.complianceLevel === 1) badges.push(['Modern', '']);
    if (this.details.complianceLevel === 0) badges.push(['Legacy', '']);
    for (const [text, cls] of badges) {
      const span = document.createElement('span');
      span.className = `badge ${cls}`.trim();
      span.textContent = text;
      this.detailBadges.append(span);
    }

    this.factType.textContent = this.typeLabel || this.details.type;
    this.factJava.textContent = `Java ${this.javaMajor}+${this.installedJava ? ` · найдена ${this.installedJava.major}` : ''}`;
    const status = STATUS_LABELS[this.status?.state] || STATUS_LABELS['not-installed'];
    this.factStatus.textContent = status.text;
    this.factInstalled.textContent = this.status?.installedAt ? formatDateTime(this.status.installedAt) : '—';
    if (this.status?.state === 'partial' && this.status.reason) this.showInfo(`Версия неполная: ${this.status.reason}. Нажмите «Установить» для восстановления.`, true);
    else this.hideInfo();
    this.setProgress({
      message: this.status?.state === 'installed' ? 'Готово к запуску' : 'Готово к установке',
      percent: this.status?.state === 'installed' ? 100 : 0,
    });
    this.updateButtons();
  }

  updateButtons() {
    const installed = this.status?.state === 'installed';
    const busy = this.busy;
    this.installBtn.disabled = busy || this.running;
    this.installBtn.textContent = installed ? 'Переустановить' : 'Установить';
    this.verifyBtn.disabled = busy || this.running || this.status?.state === 'not-installed';
    this.launchBtn.disabled = busy || this.running || !installed || !this.user;
    this.stopBtn.classList.toggle('hidden', !this.running);
    this.installBtn.classList.toggle('hidden', this.running);
    this.verifyBtn.classList.toggle('hidden', this.running);
    this.launchBtn.classList.toggle('hidden', this.running);
  }

  setBusy(value, label = null) {
    this.busy = value;
    this.updateButtons();
    if (label) this.setProgress({ message: label, percent: 0 });
  }

  setProgress({ message, percent = 0, bytesLabel = '' } = {}) {
    const value = Math.max(0, Math.min(100, Number(percent) || 0));
    if (message) this.progressLabel.textContent = message;
    this.progressPercent.textContent = `${value.toFixed(value < 10 && value % 1 !== 0 ? 1 : 0)}%`;
    this.progressBar.style.width = `${value}%`;
    this.progressBytes.textContent = bytesLabel || '';
  }

  showInfo(message, isError = false) {
    this.launchInfo.textContent = message;
    this.launchInfo.classList.toggle('error', Boolean(isError));
    this.launchInfo.classList.remove('hidden');
  }

  hideInfo() {
    this.launchInfo.classList.add('hidden');
    this.launchInfo.textContent = '';
  }

  onInstallProgress(data) {
    if (data.versionId !== this.selectedId) return;
    this.setProgress(data);
    if (data.stage === 'error') this.showInfo(data.message, true);
    if (data.stage === 'done') {
      this.setStatus(`Установка ${data.versionId} завершена`);
    }
  }

  onJavaProgress(data) {
    if (this.busy) this.setProgress(data);
  }

  onLaunchProgress(data) {
    if (data.versionId !== this.selectedId && this.selectedId) return;
    this.setProgress(data);
  }

  onLaunchExit(data) {
    this.running = false;
    this.busy = false;
    this.updateButtons();
    if (data.code === 0) {
      this.setProgress({ message: 'Minecraft завершил работу', percent: 100 });
      this.showInfo(`Игра завершилась. Лог: ${data.logFile}`);
    } else {
      this.setProgress({ message: `Minecraft завершился с кодом ${data.code}`, percent: 100 });
      this.showInfo(`Игра завершилась с кодом ${data.code}. Проверьте лог: ${data.logFile}`, true);
      this.notify(`Minecraft завершился с кодом ${data.code}. Откройте раздел «Логи».`, 'error');
    }
    this.setStatus('Игра закрыта');
  }

  onLaunchLog(data) {
    if (this.selectedId && data.versionId !== this.selectedId) return;
    if (!this.running) return;
    const lastLine = String(data.text || '').trim().split(/\r?\n/).filter(Boolean).pop();
    if (lastLine) this.setStatus(lastLine.slice(0, 160));
  }

  async install() {
    if (this.busy || !this.selectedId || !this.user) return;
    const versionId = this.selectedId;
    this.setBusy(true, 'Подготовка установки…');
    this.setProgress({ message: `Подготовка ${versionId}…`, percent: 0 });
    this.hideInfo();
    try {
      const result = await call(vibe.install.start({
        versionId,
        force: this.status?.state === 'installed',
      }));
      this.status = result.status || { state: 'installed' };
      if (this.status.state === 'installed') this.installedIds.add(versionId);
      this.setProgress({ message: `Установка ${versionId} завершена`, percent: 100 });
      this.renderDetails();
      this.renderList();
      this.setStatus(`Установлено файлов: ${result.files || '—'}`);
      this.notify(`${versionId} установлена`, 'info');
    } catch (error) {
      this.showInfo(error.message, true);
      this.setProgress({ message: 'Ошибка установки', percent: 100 });
      this.notify(error.message, 'error');
    } finally {
      this.busy = false;
      this.updateButtons();
    }
  }

  async verify() {
    if (this.busy || !this.selectedId) return;
    this.setBusy(true, 'Проверка целостности…');
    this.showInfo('Проверка файлов может занять несколько секунд.', false);
    try {
      const result = await call(vibe.install.verify({ versionId: this.selectedId }));
      if (result.ok) {
        this.notify('Все файлы версии на месте, хеши совпадают.', 'info');
        this.showInfo(`Проверено файлов: ${result.checked}. Повреждений не найдено.`);
      } else {
        this.notify(`Найдено проблем: ${result.issues.length}`, 'warn');
        this.showInfo(`Найдено проблем: ${result.issues.length}. Первая: ${result.issues[0]?.file} (${result.issues[0]?.reason}). Нажмите «Установить» для восстановления.`, true);
      }
    } catch (error) {
      this.notify(error.message, 'error');
      this.showInfo(error.message, true);
    } finally {
      this.busy = false;
      this.updateButtons();
    }
  }

  async launch() {
    if (this.busy || this.running || !this.selectedId || !this.user) return;
    const versionId = this.selectedId;
    this.setBusy(true, 'Поиск Java…');
    this.hideInfo();
    try {
      const result = await call(vibe.launch.start({ versionId }));
      this.running = true;
      this.busy = false;
      this.updateButtons();
      this.setProgress({ message: `Minecraft ${versionId} запущен`, percent: 100 });
      this.showInfo(`PID ${result.pid} · Java ${result.java.major} (${result.java.source}) · Лог: ${result.logFile}`);
      this.setStatus(`Minecraft ${versionId} запущен`);
      this.notify(`Minecraft ${versionId} запущен`, 'info');
      this.onGameStarted?.(result);
    } catch (error) {
      this.showInfo(error.message, true);
      this.notify(error.message, 'error');
      this.setStatus('Ошибка запуска');
      this.setProgress({ message: 'Ошибка запуска', percent: 0 });
    } finally {
      this.busy = false;
      this.updateButtons();
    }
  }

  async stop() {
    this.stopBtn.disabled = true;
    try {
      await call(vibe.launch.stop());
      this.setStatus('Остановка Minecraft…');
    } catch (error) {
      this.notify(error.message, 'error');
    } finally {
      this.stopBtn.disabled = false;
    }
  }
}

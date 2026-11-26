import { call, formatBytes, formatDateTime, vibe } from './api.js';

export class LogsView {
  constructor({ notify }) {
    this.notify = notify;
    this.logs = [];
    this.selected = 'launcher';
    this.list = document.getElementById('logList');
    this.content = document.getElementById('logContent');
    this.title = document.getElementById('logTitle');
    document.getElementById('refreshLogs').addEventListener('click', () => this.refresh());
    document.getElementById('openLogsFolder').addEventListener('click', () => this.openFolder());
    document.getElementById('copyLog').addEventListener('click', () => this.copy());
    this.list.addEventListener('click', (event) => {
      const item = event.target.closest('.log-item');
      if (item?.dataset.name) this.read(item.dataset.name);
    });
  }

  async refresh({ selectName = null } = {}) {
    try {
      const data = await call(vibe.logs.list());
      this.logs = data.logs || [];
      this.renderList();
      const wanted = selectName || (this.selected === 'launcher' ? 'launcher' : this.selected);
      await this.read(wanted || 'launcher');
    } catch (error) { this.notify(error.message, 'error'); }
  }

  renderList() {
    const fragment = document.createDocumentFragment();
    const entries = [
      { name: 'launcher', label: 'launcher.log', sub: 'Системный лог лаунчера' },
      ...this.logs.map((log) => ({ name: log.name, label: log.name, sub: `${formatBytes(log.size)} · ${formatDateTime(log.modified)}` })),
    ];
    for (const entry of entries) {
      const item = document.createElement('div');
      item.className = `log-item${this.selected === entry.name ? ' selected' : ''}`;
      item.dataset.name = entry.name;
      const strong = document.createElement('strong');
      strong.textContent = entry.label;
      const span = document.createElement('span');
      span.textContent = entry.sub;
      item.append(strong, span);
      fragment.append(item);
    }
    this.list.replaceChildren(fragment);
  }

  async read(name) {
    this.selected = name;
    this.renderList();
    this.title.textContent = name === 'launcher' ? 'launcher.log' : name;
    this.content.textContent = 'Загрузка…';
    try {
      const data = await call(vibe.logs.read({ name }));
      this.content.textContent = data.text || '(лог пуст)';
      this.content.scrollTop = this.content.scrollHeight;
    } catch (error) {
      this.content.textContent = error.message;
      this.notify(error.message, 'error');
    }
  }

  async openFolder() {
    try { await call(vibe.logs.openFolder()); } catch (error) { this.notify(error.message, 'error'); }
  }

  async copy() {
    try {
      await navigator.clipboard.writeText(this.content.textContent || '');
      this.notify('Лог скопирован в буфер обмена', 'info');
    } catch { this.notify('Не удалось скопировать лог', 'warn'); }
  }

  onLaunchStarted(logFile) {
    const name = String(logFile || '').split(/[\\/]/).pop();
    if (name) {
      this.selected = name;
      this.refresh({ selectName: name });
    }
  }
}

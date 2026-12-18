import { formatDate } from './api.js';
import { createHearts, setHearts } from './hearts.js';

const PAGE_SIZE = 90;

export class CatalogView {
  constructor(store, { openVersionModal, notify }) {
    this.store = store;
    this.openVersionModal = openVersionModal;
    this.notify = notify;
    this.limit = PAGE_SIZE;
    this.search = document.getElementById('versionSearch');
    this.type = document.getElementById('versionType');
    this.list = document.getElementById('versionList');
    this.count = document.getElementById('versionCount');
    this.loadMore = document.getElementById('loadMoreBtn');
    this.previewEmpty = document.getElementById('previewEmpty');
    this.previewBody = document.getElementById('previewBody');
    this.lastVersions = null;
    this.lastSelected = null;
    this.lastStatus = null;
    this.lastInstalledSize = -1;
    this.hearts = document.getElementById('previewHearts');
    this.preview = {
      type: document.getElementById('previewType'),
      id: document.getElementById('previewId'),
      date: document.getElementById('previewDate'),
      java: document.getElementById('previewJava'),
      status: document.getElementById('previewStatus'),
      installed: document.getElementById('previewInstalled'),
      play: document.getElementById('previewPlay'),
      manage: document.getElementById('previewManage'),
      label: document.getElementById('previewProgressLabel'),
      percent: document.getElementById('previewProgressPercent'),
    };
    createHearts(this.hearts, 10);
    this.bind();
    store.subscribe((state) => this.render(state));
  }

  show(state = this.store.get()) {
    // Reuse the rendered list when nothing changed; only the preview needs a
    // refresh. Re-entering the catalog used to rebuild up to 90 DOM rows.
    if (
      this.lastVersions !== state.versions
      || this.lastSelected !== state.selectedId
      || this.lastStatus !== state.status
      || this.lastInstalledSize !== state.installedIds.size
    ) {
      this.renderList(state);
      this.lastVersions = state.versions;
      this.lastSelected = state.selectedId;
      this.lastStatus = state.status;
      this.lastInstalledSize = state.installedIds.size;
    }
    this.renderPreview(state);
  }

  bind() {
    let timer;
    this.search.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        this.limit = PAGE_SIZE;
        this.renderList(this.store.get());
      }, 80);
    });
    this.type.addEventListener('change', () => {
      this.limit = PAGE_SIZE;
      this.renderList(this.store.get());
    });
    this.loadMore.addEventListener('click', () => {
      this.limit += PAGE_SIZE;
      this.renderList(this.store.get());
    });
    document.getElementById('refreshVersions').addEventListener('click', () => {
      this.notify('Обновляем Version Manifest Mojang…', 'info');
      this.store.loadVersions({ force: true }).catch((error) => this.notify(error.message, 'error'));
    });
    document.getElementById('previewPlay').addEventListener('click', () => this.store.launch());
    document.getElementById('previewManage').addEventListener('click', () => this.openVersionModal());
    this.list.addEventListener('click', (event) => {
      const row = event.target.closest('.version-row');
      if (!row) return;
      const id = row.dataset.id;
      if (event.target.closest('.vaction')) {
        event.stopPropagation();
        this.store.selectVersion(id).then(() => {
          if (this.store.get().installedIds.has(id)) this.store.launch();
          else this.openVersionModal();
        });
        return;
      }
      this.store.selectVersion(id);
    });
    this.list.addEventListener('dblclick', (event) => {
      if (event.target.closest('.version-row')) this.openVersionModal();
    });
  }

  filtered(state) {
    const query = this.search.value.trim().toLowerCase();
    const type = this.type.value;
    return CatalogView.catalogVersions(state).filter((version) => {
      if (type !== 'all' && version.type !== type) return false;
      if (query && !version.id.toLowerCase().includes(query) && !String(version.name || '').toLowerCase().includes(query)) return false;
      return true;
    });
  }

  static catalogVersions(state) {
    return (state.versions || []).filter((version) => version.kind !== 'build');
  }

  render(state) {
    if (!document.getElementById('view-catalog')?.classList.contains('active')) return;
    if (this.lastVersions !== state.versions || this.lastSelected !== state.selectedId || this.lastStatus !== state.status || this.lastInstalledSize !== state.installedIds.size) {
      this.renderList(state);
      this.lastVersions = state.versions;
      this.lastSelected = state.selectedId;
      this.lastStatus = state.status;
      this.lastInstalledSize = state.installedIds.size;
    }
    this.renderPreview(state);
  }

  renderList(state) {
    const filtered = this.filtered(state);
    this.count.textContent = `${filtered.length} из ${CatalogView.catalogVersions(state).length}`;
    const visible = filtered.slice(0, this.limit);
    const fragment = document.createDocumentFragment();
    for (const version of visible) {
      const row = document.createElement('div');
      row.className = `version-row${version.id === state.selectedId ? ' selected' : ''}${version.latestRelease ? ' latest' : ''}`;
      row.dataset.id = version.id;
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', version.id === state.selectedId ? 'true' : 'false');
      const installed = state.installedIds.has(version.id);
      const main = document.createElement('div');
      main.className = 'v-main';
      const name = document.createElement('div');
      name.className = 'vid';
      const status = document.createElement('span');
      status.className = `vstatus${installed ? ' ok' : ''}`;
      status.title = installed ? 'Установлена' : 'Не установлена';
      name.append(status, document.createTextNode(version.id));
      const sub = document.createElement('div');
      sub.className = 'vsub';
      sub.textContent = `${version.typeLabel} · ${formatDate(version.releaseTime)}`;
      main.append(name, sub);
      const tag = document.createElement('span');
      tag.className = 'vtag';
      tag.textContent = version.latestRelease ? 'LATEST' : version.latestSnapshot ? 'SNAP' : version.typeLabel;
      const action = document.createElement('button');
      action.type = 'button';
      action.className = 'vaction';
      action.textContent = installed ? 'Играть' : 'Выбрать';
      row.append(main, tag, action);
      fragment.append(row);
    }
    this.list.replaceChildren(fragment);
    this.loadMore.classList.toggle('hidden', filtered.length <= this.limit);
    this.loadMore.textContent = `Показать ещё ${Math.min(PAGE_SIZE, Math.max(0, filtered.length - this.limit))}`;
  }

  renderPreview(state) {
    const entry = state.versions.find((version) => version.id === state.selectedId);
    if (!entry) {
      this.previewEmpty.classList.remove('hidden');
      this.previewBody.classList.add('hidden');
      return;
    }
    this.previewEmpty.classList.add('hidden');
    this.previewBody.classList.remove('hidden');
    this.preview.type.textContent = state.typeLabel || entry.typeLabel;
    this.preview.id.textContent = entry.id;
    this.preview.date.textContent = `Опубликована ${formatDate(state.releaseTime || entry.releaseTime)}`;
    this.preview.java.textContent = state.javaMajor ? `Java ${state.javaMajor}+` : 'уточняется';
    const installed = state.status?.state === 'installed';
    this.preview.status.textContent = installed ? 'Установлена' : state.status?.state === 'partial' ? 'Неполная' : 'Не установлена';
    this.preview.installed.textContent = state.status?.installedAt ? formatDate(state.status.installedAt) : '—';
    const play = this.preview.play;
    play.disabled = !installed || state.busy || state.running || !state.user;
    play.classList.toggle('hidden', state.running);
    this.preview.manage.disabled = state.running;
    this.preview.label.textContent = state.progress.message || (installed ? 'Готово к запуску' : 'Готово к установке');
    this.preview.percent.textContent = `${Math.round(state.progress.percent || (installed ? 100 : 0))}%`;
    setHearts(this.hearts, state.progress.percent || (installed ? 100 : 0), { beating: state.busy });
  }
}

import { formatDate } from './api.js';

export class BuildsView {
  constructor(store, { navigate, openVersionModal }) {
    this.store = store;
    this.navigate = navigate;
    this.openVersionModal = openVersionModal;
    this.grid = document.getElementById('buildsGrid');
    document.getElementById('buildsCatalogBtn').addEventListener('click', () => this.navigate('catalog'));
    store.subscribe((state) => this.render(state));
  }

  async selectAnd(id, action) {
    await this.store.selectVersion(id);
    if (action === 'launch') await this.store.launch();
    else this.openVersionModal();
  }

  render(state) {
    const installed = [...state.installedIds]
      .map((id) => state.versions.find((version) => version.id === id))
      .filter(Boolean);
    if (installed.length === 0) {
      this.grid.innerHTML = `<div class="empty-state">
        <div class="empty-icon">▦</div>
        <h2>Пока пусто</h2>
        <p>Установите первую версию в каталоге — она появится здесь.</p>
      </div>`;
      return;
    }
    const fragment = document.createDocumentFragment();
    for (const version of installed) {
      const card = document.createElement('article');
      card.className = 'build-card stone-panel';
      const badge = document.createElement('span');
      badge.className = 'build-badge';
      badge.textContent = version.latestRelease ? 'LATEST RELEASE' : version.typeLabel.toUpperCase();
      const title = document.createElement('h3');
      title.textContent = version.id;
      const meta = document.createElement('div');
      meta.className = 'meta';
      meta.textContent = `${version.typeLabel} · ${formatDate(version.releaseTime)}`;
      const actions = document.createElement('div');
      actions.className = 'build-actions';
      const play = document.createElement('button');
      play.type = 'button';
      play.className = 'btn btn-play btn-small';
      play.textContent = '▶ Играть';
      play.disabled = state.busy || state.running || !state.user;
      play.addEventListener('click', () => this.selectAnd(version.id, 'launch'));
      const manage = document.createElement('button');
      manage.type = 'button';
      manage.className = 'btn btn-secondary btn-small';
      manage.textContent = 'Управление';
      manage.addEventListener('click', () => this.selectAnd(version.id, 'manage'));
      actions.append(play, manage);
      card.append(badge, title, meta, actions);
      fragment.append(card);
    }
    this.grid.replaceChildren(fragment);
  }
}

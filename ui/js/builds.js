import { call, formatDate, vibe } from './api.js';

export class BuildsView {
  constructor(store, { navigate, openVersionModal }) {
    this.store = store;
    this.navigate = navigate;
    this.openVersionModal = openVersionModal;
    this.grid = document.getElementById('buildsGrid');
    this.packsGrid = document.getElementById('packsGrid');
    this.packs = [];
    this.packsAt = 0;
    this.signature = '';
    document.getElementById('buildsCatalogBtn').addEventListener('click', () => this.navigate('catalog'));
    store.subscribe((state) => this.render(state));
    this.loadPacks();
  }

  async loadPacks() {
    try {
      this.packs = await call(vibe.packs.list());
      this.renderPacks();
    } catch {}
  }

  renderPacks() {
    if (!this.packsGrid) return;
    this.packsGrid.replaceChildren();
    if (!this.packs.length) {
      this.packsGrid.innerHTML = '<div class="empty-state"><h2>Пока нет сборок</h2><p>Установи сборку из Modrinth или импортируй .mrpack.</p></div>';
      return;
    }
    for (const pack of this.packs) {
      const card = document.createElement('article');
      card.className = 'build-card stone-panel';
      card.innerHTML = `<span class="build-badge">MODPACK</span><h3></h3><div class="meta"></div><div class="build-actions"></div>`;
      card.querySelector('h3').textContent = pack.name || pack.id;
      card.querySelector('.meta').textContent = `База: ${pack.baseVersion || '—'} · отдельная папка`;
      const open = document.createElement('button');
      open.type = 'button';
      open.className = 'btn btn-secondary btn-small';
      open.textContent = 'Открыть папку';
      open.addEventListener('click', () => call(vibe.packs.open({ path: pack.path })).catch(() => {}));
      card.querySelector('.build-actions').append(open);
      this.packsGrid.append(card);
    }
  }

  show() {
    this.render(this.store.get());
    this.loadPacks();
  }

  async loadPacks() {
    if (Date.now() - this.packsAt < 15000) return;
    this.packsAt = Date.now();
    try {
      this.packs = await call(vibe.packs.list());
      this.renderPacks();
    } catch {}
  }

  renderPacks() {
    if (!this.packsGrid) return;
    this.packsGrid.replaceChildren();
    if (!this.packs.length) {
      this.packsGrid.innerHTML = '<div class="empty-state"><h2>Пока нет сборок</h2><p>Установи сборку из Modrinth или импортируй .mrpack.</p></div>';
      return;
    }
    for (const pack of this.packs) {
      const card = document.createElement('article');
      card.className = 'build-card stone-panel';
      card.innerHTML = `<span class="build-badge">MODPACK</span><h3></h3><div class="meta"></div><div class="build-actions"></div>`;
      card.querySelector('h3').textContent = pack.name || pack.id;
      card.querySelector('.meta').textContent = `База: ${pack.baseVersion || '—'} · отдельная папка`;
      const open = document.createElement('button');
      open.type = 'button';
      open.className = 'btn btn-secondary btn-small';
      open.textContent = 'Открыть папку';
      open.addEventListener('click', () => call(vibe.packs.open({ path: pack.path })).catch(() => {}));
      card.querySelector('.build-actions').append(open);
      this.packsGrid.append(card);
    }
  }

  async selectAnd(id, action) {
    await this.store.selectVersion(id);
    if (action === 'launch') await this.store.launch();
    else this.openVersionModal();
  }

  render(state, force = false) {
    if (!force && !document.getElementById('view-builds')?.classList.contains('active')) return;
    const installed = [...state.installedIds]
      .map((id) => state.versions.find((version) => version.id === id))
      .filter(Boolean);
    const signature = installed.map((version) => version.id).join(',');
    const interactive = `${signature}|${state.busy}|${state.running}|${state.user?.id || ''}`;
    if (!force && interactive === this.signature) return;
    this.signature = interactive;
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

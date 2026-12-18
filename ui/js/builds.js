import { call, formatDate, vibe } from './api.js';

const LOADER_LABELS = { fabric: 'Fabric', forge: 'Forge', vanilla: 'Vanilla' };

export class BuildsView {
  constructor(store, { navigate, openVersionModal, notify } = {}) {
    this.store = store;
    this.navigate = navigate;
    this.openVersionModal = openVersionModal;
    this.notify = notify || (() => {});
    this.grid = document.getElementById('buildsGrid');
    this.signature = '';
    document.getElementById('buildsCatalogBtn').addEventListener('click', () => this.navigate('modrinth'));
    store.subscribe((state) => this.render(state));
  }

  show() {
    this.render(this.store.get(), true);
  }

  async selectAnd(id, action) {
    await this.store.selectVersion(id);
    if (action === 'launch') await this.store.launch();
    else this.openVersionModal();
  }

  async openFolder(version) {
    try {
      await call(vibe.builds.openFolder({ buildId: version.id }));
    } catch (error) {
      this.notify(error.message, 'error');
    }
  }

  async removeBuild(version, button) {
    const name = version.name || version.id;
    if (!window.confirm(`Удалить отдельную сборку «${name}»? Её моды, конфиги и миры в папке instances/${version.id} будут удалены.`)) return;
    button.disabled = true;
    try {
      await call(vibe.builds.remove({ buildId: version.id }));
      this.notify(`Сборка «${name}» удалена`, 'info');
      await this.store.loadVersions();
    } catch (error) {
      button.disabled = false;
      this.notify(error.message, 'error');
    }
  }

  render(state, force = false) {
    if (!force && !document.getElementById('view-builds')?.classList.contains('active')) return;
    const installed = [...state.installedIds]
      .map((id) => state.versions.find((version) => version.id === id))
      .filter(Boolean);
    const signature = installed.map((version) => `${version.id}:${version.name || ''}`).join(',');
    const interactive = `${signature}|${state.busy}|${state.running}|${state.user?.id || ''}`;
    if (!force && interactive === this.signature) return;
    this.signature = interactive;
    if (installed.length === 0) {
      this.grid.innerHTML = `<div class="empty-state">
        <div class="empty-icon">▦</div>
        <h2>Пока пусто</h2>
        <p>Установите версию в каталоге или сборку в Modrinth — она появится здесь.</p>
      </div>`;
      return;
    }
    const fragment = document.createDocumentFragment();
    for (const version of installed) {
      const isBuild = version.kind === 'build';
      const card = document.createElement('article');
      card.className = `build-card stone-panel${isBuild ? ' build-card-modpack' : ''}`;
      card.dataset.versionId = version.id;
      const badge = document.createElement('span');
      badge.className = 'build-badge';
      badge.textContent = isBuild
        ? `MODPACK · ${(LOADER_LABELS[version.loader] || version.loader || 'VANILLA').toUpperCase()}`
        : version.latestRelease ? 'LATEST RELEASE' : version.typeLabel.toUpperCase();
      const title = document.createElement('h3');
      title.textContent = isBuild ? (version.name || version.id) : version.id;
      const meta = document.createElement('div');
      meta.className = 'meta';
      meta.textContent = isBuild
        ? `База Minecraft ${version.baseVersion} · ${LOADER_LABELS[version.loader] || version.loader || 'vanilla'}${version.createdAt ? ` · ${formatDate(version.createdAt)}` : ''}`
        : `${version.typeLabel} · ${formatDate(version.releaseTime)}`;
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
      if (isBuild) {
        const folder = document.createElement('button');
        folder.type = 'button';
        folder.className = 'btn btn-secondary btn-small';
        folder.textContent = 'Папка';
        folder.title = `instances/${version.id}`;
        folder.addEventListener('click', () => this.openFolder(version));
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'btn btn-secondary btn-small build-remove';
        remove.textContent = 'Удалить';
        remove.disabled = state.running && state.selectedId === version.id;
        remove.addEventListener('click', () => this.removeBuild(version, remove));
        actions.append(folder, remove);
      }
      card.append(badge, title, meta, actions);
      if (isBuild) {
        const idLine = document.createElement('div');
        idLine.className = 'build-id-line';
        idLine.textContent = `ID: ${version.id}`;
        card.insertBefore(idLine, actions);
      }
      fragment.append(card);
    }
    this.grid.replaceChildren(fragment);
  }
}

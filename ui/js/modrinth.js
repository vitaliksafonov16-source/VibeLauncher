import { call, vibe } from './api.js';

function downloads(value) {
  const number = Number(value) || 0;
  if (number >= 1_000_000) return `${(number / 1_000_000).toFixed(1)}M`;
  if (number >= 1_000) return `${(number / 1_000).toFixed(1)}K`;
  return String(number);
}

const TARGETS = { mods: 'mods', shaders: 'shaderpacks', resourcepacks: 'resourcepacks' };

export class ModrinthView {
  constructor({ store, notify }) {
    this.store = store;
    this.notify = notify;
    this.busy = false;
    this.targetsSignature = '';
    this.loadedKey = '';
    this.loadedAt = 0;
    this.search = document.getElementById('modrinthSearch');
    this.type = document.getElementById('modrinthType');
    this.target = document.getElementById('modrinthTarget');
    this.version = document.getElementById('modrinthVersion');
    this.status = document.getElementById('modrinthStatus');
    this.results = document.getElementById('modrinthResults');
    this.bind();
    store.subscribe((state) => {
      const previous = this.versionId;
      this.updateTargets(state);
      if (this.versionId !== previous && document.getElementById('view-modrinth')?.classList.contains('active')) this.load();
    });
    this.target.addEventListener('change', () => {
      this.versionId = this.target.value || null;
      this.version.textContent = this.versionId ? `Minecraft ${this.versionId}` : 'Версия не выбрана';
      this.load();
    });
  }

  bind() {
    document.getElementById('modrinthSearchBtn').addEventListener('click', () => this.load({ force: true }));
    document.getElementById('modrinthRefresh').addEventListener('click', () => this.load({ force: true }));
    document.getElementById('modrinthPerformance').addEventListener('click', () => this.installPerformance());
    document.getElementById('modrinthForge').addEventListener('click', () => this.installForge());
    this.search.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') this.load({ force: true });
    });
    this.type.addEventListener('change', () => this.load());
    this.results.addEventListener('click', (event) => {
      const button = event.target.closest('[data-modrinth-install]');
      if (button) this.install(button.dataset.modrinthInstall, button);
    });
  }

  updateTargets(state) {
    const installed = (state.versions || []).filter((version) => state.installedIds.has(version.id));
    const signature = `${installed.map((version) => version.id).join(',')}|${state.selectedId || ''}`;
    if (signature === this.targetsSignature && this.target.options.length) {
      const wanted = this.target.value || state.selectedId || installed[0]?.id || null;
      this.versionId = wanted;
      this.version.textContent = wanted ? `Minecraft ${wanted}` : 'Версия не выбрана';
      return;
    }
    this.targetsSignature = signature;
    const current = this.target.value;
    this.target.replaceChildren();
    if (!installed.length) {
      const option = document.createElement('option');
      option.value = ''; option.textContent = 'Нет установленных сборок';
      this.target.append(option);
      this.versionId = null;
      this.version.textContent = 'Версия не выбрана';
      return;
    }
    for (const version of installed) {
      const option = document.createElement('option');
      option.value = version.id; option.textContent = version.id;
      this.target.append(option);
    }
    const wanted = installed.some((version) => version.id === current)
      ? current
      : (installed.some((version) => version.id === state.selectedId) ? state.selectedId : installed[0].id);
    this.target.value = wanted;
    this.versionId = wanted;
    this.version.textContent = `Minecraft ${wanted}`;
  }

  show() {
    this.updateTargets(this.store.get());
    this.load();
  }

  async load({ force = false } = {}) {
    if (this.busy) return;
    const versionId = this.target.value || this.store.get().selectedId;
    this.versionId = versionId || null;
    if (!versionId) {
      this.status.textContent = 'Сначала выберите установленную сборку.';
      this.results.replaceChildren();
      return;
    }
    // Modrinth searches are rate-limited; reopening the tab within 30 s keeps
    // the existing list instead of firing another request and rebuilding cards.
    const key = `${versionId}|${this.search.value.trim()}|${this.type.value}`;
    if (!force && key === this.loadedKey && Date.now() - this.loadedAt < 30000) return;
    this.loadedKey = key;
    this.loadedAt = Date.now();
    this.busy = true;
    this.status.textContent = 'Запрос к Modrinth…';
    try {
      const data = await call(vibe.modrinth.search({
        query: this.search.value.trim(),
        type: this.type.value,
        gameVersion: versionId,
        limit: 20,
      }));
      if (this.target.value !== versionId) return;
      this.render(data.hits || [], data.total || 0);
    } catch (error) {
      this.status.textContent = error.message;
      this.notify(error.message, 'error');
    } finally {
      this.busy = false;
    }
  }

  render(hits, total) {
    this.status.textContent = hits.length
      ? `Найдено ${total || hits.length}. Установка в папку версии ${this.versionId}.`
      : `Ничего не найдено для Minecraft ${this.versionId}.`;
    this.results.replaceChildren();
    for (const hit of hits) {
      const card = document.createElement('article');
      card.className = 'modrinth-card stone-panel';
      const head = document.createElement('div'); head.className = 'modrinth-card-head';
      const icon = document.createElement('div'); icon.className = 'modrinth-icon';
      if (hit.iconUrl) {
        const image = document.createElement('img');
        image.loading = 'lazy'; image.referrerPolicy = 'no-referrer'; image.src = hit.iconUrl; image.alt = '';
        image.addEventListener('error', () => image.remove());
        icon.append(image);
      } else {
        icon.textContent = (hit.title || '?').slice(0, 1).toUpperCase();
      }
      const copy = document.createElement('div'); copy.style.minWidth = '0';
      const title = document.createElement('h3'); title.textContent = hit.title;
      const author = document.createElement('div'); author.className = 'modrinth-author'; author.textContent = hit.author ? `by ${hit.author}` : 'Modrinth';
      copy.append(title, author);
      head.append(icon, copy);
      const description = document.createElement('p'); description.className = 'modrinth-desc'; description.textContent = hit.description || '';
      const meta = document.createElement('div'); meta.className = 'modrinth-meta';
      const dl = document.createElement('span'); dl.textContent = `↓ ${downloads(hit.downloads)}`;
      const type = document.createElement('span'); type.textContent = hit.projectType || this.type.value;
      meta.append(dl, type);
      const install = document.createElement('button');
      install.type = 'button'; install.className = 'btn btn-secondary btn-small';
      install.dataset.modrinthInstall = hit.id; install.textContent = 'Установить в сборку';
      install.disabled = false;
      card.append(head, description, meta, install);
      this.results.append(card);
    }
  }

  async install(projectId, button) {
    const versionId = this.target.value;
    if (!versionId) { this.notify('Сначала выберите установленную сборку', 'warn'); return; }
    const target = TARGETS[this.type.value];
    button.disabled = true; button.textContent = 'Загрузка…';
    this.status.textContent = `Устанавливаем ${projectId}…`;
    try {
      if (this.type.value === 'modpacks') {
        const result = await call(vibe.modrinth.installModpack({ projectId, versionId }));
        this.notify(`Сборка «${result.name}» импортирована в отдельную папку: ${result.packPath}`, 'info');
        this.status.textContent = `Сборка установлена отдельно: ${versionId}`;
        button.textContent = 'Установлено';
        await this.store.loadVersions({ preferred: versionId });
        return;
      }
      const result = await call(vibe.modrinth.install({ projectId, versionId, target }));
      const deps = Math.max(0, (result.installed?.length || 1) - 1);
      this.notify(`${result.filename} установлен в ${versionId}${deps ? ` (+${deps} зависимостей)` : ''}`, 'info');
      this.status.textContent = `Установлено: ${result.filename}${deps ? ` (+${deps})` : ''}`;
      button.textContent = 'Установлено';
    } catch (error) {
      button.disabled = false; button.textContent = 'Установить в сборку';
      this.status.textContent = `Ошибка: ${error.message}`;
      this.notify(error.message, 'error');
    }
  }

  async installPerformance() {
    const versionId = this.target.value;
    if (!versionId) { this.notify('Сначала выберите установленную сборку', 'warn'); return; }
    const button = document.getElementById('modrinthPerformance');
    button.disabled = true; button.textContent = 'Установка Fabric…';
    try {
      const result = await call(vibe.loaders.performance({ versionId }));
      this.notify(`Fabric ${result.loaderVersion} + Sodium + Iris установлены в ${versionId}`, 'info');
      button.textContent = 'Fabric установлен';
    } catch (error) {
      button.disabled = false; button.textContent = 'Fabric + Sodium + Iris';
      this.notify(error.message, 'error');
    }
  }

  async installForge() {
    const versionId = this.target.value;
    if (!versionId) { this.notify('Сначала выберите установленную сборку', 'warn'); return; }
    const button = document.getElementById('modrinthForge');
    button.disabled = true; button.textContent = 'Установка Forge…';
    try {
      const result = await call(vibe.loaders.forge({ versionId }));
      this.notify(`Forge ${result.loaderVersion} установлен в ${versionId}`, 'info');
      button.textContent = 'Forge установлен';
    } catch (error) {
      button.disabled = false; button.textContent = 'Forge';
      this.notify(error.message, 'error');
    }
  }
}

import { call, vibe } from './api.js';

const LABELS = {
  mods: { eyebrow: 'МОДЫ', title: 'Моды', note: 'Моды этой сборки. Каждая версия Minecraft хранит свои моды, ресурсы и миры в отдельной папке instances.' },
  shaderpacks: { eyebrow: 'ШАЙДЕРЫ', title: 'Шейдеры', note: 'Шейдерпаки этой сборки. Для них нужен Iris/OptiFine или совместимый клиент.' },
  resourcepacks: { eyebrow: 'РЕСУРСПАКИ', title: 'Ресурспаки', note: 'Ресурспаки этой сборки. Они не смешиваются с другими версиями.' },
  saves: { eyebrow: 'МИРЫ', title: 'Миры', note: 'Сохранения этой сборки. Каждая версия хранит свои миры отдельно.' },
};

export class ContentView {
  constructor({ notify, store }) {
    this.notify = notify;
    this.store = store;
    this.active = 'mods';
    this.data = null;
    this.versionId = null;
    this.lastScanAt = 0;
    this.scanSeq = 0;
    this.tabs = [...document.querySelectorAll('.content-tab')];
    this.list = document.getElementById('contentList');
    this.title = document.getElementById('contentTitle');
    this.eyebrow = document.getElementById('contentEyebrow');
    this.path = document.getElementById('contentPath');
    this.count = document.getElementById('contentCount');
    this.note = document.getElementById('contentNote');
    this.onProgress = null;
    vibe.on('pack:progress', (data) => {
      if (data?.source === 'file' && typeof this.onProgress === 'function') this.onProgress(data);
    });
    this.bind();
    this.store?.subscribe((state) => {
      if (state.selectedId === this.versionId) return;
      this.versionId = state.selectedId || null;
      if (document.getElementById('view-content')?.classList.contains('active')) this.refresh();
    });
  }

  bind() {
    for (const tab of this.tabs) {
      tab.addEventListener('click', () => {
        this.active = tab.dataset.content;
        this.tabs.forEach((item) => item.classList.toggle('active', item === tab));
        this.render();
      });
    }
    document.getElementById('refreshContent').addEventListener('click', () => this.refresh());
    document.getElementById('importPack').addEventListener('click', () => this.importPack());
    document.getElementById('toggleMods').addEventListener('click', () => this.toggleMods());
    document.getElementById('openContentFolder').addEventListener('click', () => this.open(this.active));
    document.getElementById('openGameFolder').addEventListener('click', () => this.open('game'));
  }

  async refresh({ force = true } = {}) {
    this.versionId = this.store?.get().selectedId || this.versionId;
    if (!this.versionId) {
      this.data = null;
      this.render();
      return;
    }
    const age = Date.now() - this.lastScanAt;
    if (!force && this.data?.versionId === this.versionId && age < 8000) {
      this.render();
      return;
    }
    try {
      const versionId = this.versionId;
      const seq = ++this.scanSeq;
      const data = await call(vibe.content.scan({ versionId }));
      if (this.versionId !== versionId || seq !== this.scanSeq) return;
      this.data = data;
      this.lastScanAt = Date.now();
      this.render();
    } catch (error) {
      this.notify(error.message, 'error');
    }
  }

  async importPack() {
    const selectedId = this.versionId || this.store?.get().selectedId || null;
    const onProgress = (data) => {
      if (!data?.message) return;
      this.note.textContent = `${data.message}${Number.isFinite(Number(data.percent)) ? ` · ${Math.round(Number(data.percent))}%` : ''}`;
    };
    if (!selectedId) {
      this.notify('Сначала выберите установленную сборку', 'warn');
      return;
    }
    this.onProgress = onProgress;
    try {
      const result = await call(vibe.content.importPack({ versionId: selectedId }));
      if (result?.cancelled) return;
      if (result?.separate) {
        const loader = result.loader && result.loader !== 'vanilla' ? ` · ${result.loader}` : '';
        this.notify(`Сборка «${result.name}» добавлена отдельной версией: Minecraft ${result.baseVersion}${loader}`, 'info');
        await this.store.loadVersions({ preferred: result.buildId || selectedId });
        return;
      }
      this.notify(`Пак «${result.name}» импортирован: файлов ${result.files}`, 'info');
      await this.refresh();
    } catch (error) {
      this.notify(error.message, 'error');
    } finally {
      this.onProgress = null;
    }
  }

  async toggleMod(name, enabled) {
    if (!this.versionId) return;
    try {
      await call(vibe.content.toggleMod({ versionId: this.versionId, name, enabled }));
      this.notify(enabled ? 'Мод включён.' : 'Мод отключён, файл сохранён как .disabled.', 'info');
      await this.refresh();
    } catch (error) { this.notify(error.message, 'error'); }
  }

  async toggleMods() {
    if (!this.versionId) { this.notify('Сначала выберите установленную сборку', 'warn'); return; }
    try {
      const enabled = this.data?.modsEnabled !== false;
      const result = await call(vibe.content.toggleMods({ versionId: this.versionId, enabled: !enabled }));
      this.notify(result.enabled ? 'Моды включены.' : 'Моды отключены. Файлы остались в mods.off.', 'info');
      await this.refresh();
    } catch (error) {
      this.notify(error.message, 'error');
    }
  }

  async open(type) {
    if (!this.versionId) {
      this.notify('Сначала выберите версию Minecraft', 'warn');
      return;
    }
    try {
      await call(vibe.content.open({ type, versionId: this.versionId }));
    } catch (error) {
      this.notify(error.message, 'error');
    }
  }

  show(type = null) {
    if (type === 'game') { this.open('game'); return; }
    if (type) {
      this.active = type;
      this.tabs.forEach((tab) => tab.classList.toggle('active', tab.dataset.content === type));
    }
    this.refresh({ force: false });
  }

  render() {
    const label = LABELS[this.active];
    const info = this.data?.[this.active];
    this.eyebrow.textContent = label.eyebrow;
    this.title.textContent = this.versionId ? `${label.title} · ${this.versionId}` : label.title;
    this.path.textContent = info?.path || this.data?.instancePath || '—';
    this.count.textContent = `${info?.count || 0} файлов`;
    const toggle = document.getElementById('toggleMods');
    if (toggle) toggle.textContent = this.data?.modsEnabled === false ? 'Включить моды' : 'Отключить моды';
    this.note.textContent = info?.error || this.data?.error || (info?.truncated ? 'Показаны первые 200 файлов. Откройте папку, чтобы увидеть все.' : label.note);
    this.list.replaceChildren();
    if (!this.versionId) {
      const empty = document.createElement('div');
      empty.className = 'content-empty';
      empty.textContent = 'Сначала выберите версию Minecraft в каталоге — у каждой версии будет своя папка.';
      this.list.append(empty);
      return;
    }
    if (!info || info.count === 0) {
      const empty = document.createElement('div');
      empty.className = 'content-empty';
      empty.textContent = this.active === 'saves' ? 'Миров пока нет.' : 'Папка пуста.';
      this.list.append(empty);
      return;
    }
    for (const name of info.names) {
      const item = document.createElement('div');
      item.className = 'content-item';
      const label = document.createElement('span');
      label.textContent = name;
      item.append(label);
      if (this.active === 'mods' && this.data?.modsEnabled !== false && /\.jar(\.disabled)?$/i.test(name)) {
        const enabled = !name.toLowerCase().endsWith('.disabled');
        const toggle = document.createElement('button');
        toggle.type = 'button';
        toggle.className = `mod-switch${enabled ? ' on' : ''}`;
        toggle.textContent = enabled ? 'ВКЛ' : 'ВЫКЛ';
        toggle.title = enabled ? 'Отключить этот мод' : 'Включить этот мод';
        toggle.addEventListener('click', () => this.toggleMod(name, !enabled));
        item.append(toggle);
      }
      this.list.append(item);
    }
  }
}

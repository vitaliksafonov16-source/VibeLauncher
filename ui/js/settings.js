import { call, formatDateTime, vibe } from './api.js';
import { THEMES, applyPanorama, applyTheme } from './theme.js';

export class SettingsView {
  constructor({ notify, onSaved, onPersonalize, onLogout, openContent }) {
    this.notify = notify;
    this.onSaved = onSaved;
    this.onPersonalize = onPersonalize;
    this.onLogout = onLogout;
    this.openContent = openContent;
    this.settings = null;
    this.appInfo = null;
    this.persistTimer = null;
    this.javaList = [];
    this.busy = false;
    this.tabs = [...document.querySelectorAll('.settings-tab')];
    this.panels = [...document.querySelectorAll('.settings-panel')];
    this.gameDir = document.getElementById('gameDir');
    this.gameDirEcho = document.getElementById('gameDirEcho');
    this.memoryRange = document.getElementById('memoryRange');
    this.memoryMb = document.getElementById('memoryMb');
    this.javaMode = document.getElementById('javaMode');
    this.javaPath = document.getElementById('javaPath');
    this.javaPathField = document.getElementById('javaPathField');
    this.themeGrid = document.getElementById('themeGrid');
    this.accentColor = document.getElementById('accentColor');
    this.panoramaPreview = document.getElementById('panoramaPreview');
    this.panoramaData = '';
    this.bind();
  }

  bind() {
    for (const tab of this.tabs) {
      tab.addEventListener('click', () => {
        const name = tab.dataset.settings;
        this.tabs.forEach((item) => item.classList.toggle('active', item === tab));
        this.panels.forEach((panel) => panel.classList.toggle('active', panel.dataset.settingsPanel === name));
      });
    }
    document.getElementById('browseGameDir').addEventListener('click', () => this.chooseGameDir());
    document.getElementById('browseJava').addEventListener('click', () => this.chooseJava());
    document.getElementById('detectJava').addEventListener('click', () => this.detectJava());
    document.getElementById('saveSettings').addEventListener('click', () => this.save());
    document.getElementById('openDataDir').addEventListener('click', () => this.openData());
    document.getElementById('openDataFolder2').addEventListener('click', () => this.openData());
    document.getElementById('settingsOpenGame').addEventListener('click', () => this.openContent('game'));
    document.getElementById('settingsOpenSaves').addEventListener('click', () => this.openContent('saves'));
    document.getElementById('settingsLogout').addEventListener('click', () => this.onLogout?.());
    this.memoryRange.addEventListener('input', () => { this.memoryMb.value = this.memoryRange.value; this.syncMemoryFill(); });
    this.memoryMb.addEventListener('input', () => {
      const value = Math.max(512, Math.min(32768, Number(this.memoryMb.value) || 4096));
      this.memoryRange.value = Math.min(16384, value);
      this.syncMemoryFill();
    });
    this.javaMode.addEventListener('change', () => this.updateJavaMode());
    document.getElementById('checkUpdate')?.addEventListener('click', () => this.checkUpdate());
    this.bindPersonalization();
  }

  syncMemoryFill() {
    const min = Number(this.memoryRange.min) || 0;
    const max = Number(this.memoryRange.max) || 100;
    const percent = ((Number(this.memoryRange.value) - min) / (max - min)) * 100;
    this.memoryRange.style.setProperty('--fill', Math.max(0, Math.min(100, percent)).toFixed(2));
  }

  bindPersonalization() {
    this.themeGrid?.replaceChildren();
    for (const [id, theme] of Object.entries(THEMES)) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'theme-card';
      button.dataset.theme = id;
      const swatch = document.createElement('span');
      swatch.className = 'theme-swatch';
      swatch.style.setProperty('--swatch-a', theme.accent);
      swatch.style.setProperty('--swatch-b', theme.surface2);
      const name = document.createElement('strong');
      name.textContent = theme.name;
      const note = document.createElement('small');
      note.textContent = theme.note;
      button.append(swatch, name, note);
      button.addEventListener('click', () => {
        this.settings = { ...this.settings, theme: id, accent: '' };
        this.accentColor.value = theme.accent;
        document.getElementById('accentValue').textContent = theme.accent.toUpperCase();
        this.syncThemeCards();
        this.personalize({ theme: id, accent: '' });
      });
      this.themeGrid.append(button);
    }
    document.getElementById('glassPreset')?.addEventListener('change', (event) => {
      this.settings = { ...this.settings, glassMode: event.target.value, glass: event.target.value !== 'off' };
      applyTheme(this.settings);
      this.personalize({ glassMode: event.target.value, glass: event.target.value !== 'off' });
      call(vibe.window.setGlass({ mode: event.target.value })).catch(() => {});
    });
    this.accentColor?.addEventListener('input', () => {
      this.settings = { ...this.settings, accent: this.accentColor.value };
      document.getElementById('accentValue').textContent = this.accentColor.value.toUpperCase();
      applyTheme(this.settings);
      this.personalize({ accent: this.accentColor.value });
    });
    document.getElementById('accentReset')?.addEventListener('click', () => {
      this.settings = { ...this.settings, accent: '' };
      const theme = THEMES[this.settings.theme] || THEMES.vibe;
      this.accentColor.value = theme.accent;
      document.getElementById('accentValue').textContent = theme.accent.toUpperCase();
      applyTheme(this.settings);
      this.personalize({ accent: '' });
    });
    document.getElementById('reduceMotionToggle')?.addEventListener('change', (event) => {
      this.settings = { ...this.settings, reduceMotion: event.target.checked };
      applyTheme(this.settings);
      this.personalize({ reduceMotion: event.target.checked });
    });
    document.getElementById('compactToggle')?.addEventListener('change', (event) => {
      this.settings = { ...this.settings, compactMode: event.target.checked };
      applyTheme(this.settings);
      this.personalize({ compactMode: event.target.checked });
    });
    document.getElementById('choosePanorama')?.addEventListener('click', () => this.choosePanorama());
    document.getElementById('autoPanorama')?.addEventListener('click', () => this.autoPanorama());
    document.getElementById('resetPanorama')?.addEventListener('click', () => {
      this.panoramaData = '';
      if (this.panoramaPreview) this.panoramaPreview.style.backgroundImage = '';
      this.settings = { ...this.settings, panorama: '' };
      applyPanorama('');
    });
  }

  syncThemeCards() {
    const current = this.settings?.theme || 'vibe';
    this.themeGrid?.querySelectorAll('[data-theme]').forEach((card) => card.classList.toggle('active', card.dataset.theme === current));
  }

  // Personalization is persisted the moment it changes. Previously the theme
  // was only written when "Сохранить" was pressed, so relaunching without that
  // click looked like the launcher had reset the user's theme.
  personalize(patch) {
    if (!this.onPersonalize) return;
    clearTimeout(this.persistTimer);
    this.persistTimer = setTimeout(async () => {
      this.persistTimer = null;
      try {
        const saved = await this.onPersonalize(patch);
        if (saved) this.settings = { ...saved };
      } catch (error) {
        this.notify?.(`Не удалось сохранить оформление: ${error.message}`, 'warn');
      }
    }, 320);
  }

  async checkUpdate() {
    const status = document.getElementById('updateStatus');
    try {
      status.textContent = 'Проверяем GitHub…';
      const result = await call(vibe.update.check({ force: true }));
      status.textContent = result.configured === false
        ? 'Укажите репозиторий и сохраните настройки.'
        : result.available ? `Доступна ${result.latest}.` : `Установлена последняя версия (${result.current}).`;
      if (result.error) status.textContent = result.error;
    } catch (error) { status.textContent = error.message; }
  }

  async autoPanorama() {
    try {
      const result = await call(vibe.settings.autoPanorama());
      this.panoramaData = result.data || '';
      this.settings = { ...this.settings, panorama: result.path || '' };
      if (this.panoramaPreview) this.panoramaPreview.style.backgroundImage = `url("${this.panoramaData}")`;
      applyPanorama(this.panoramaData);
      this.notify('Взял последний скриншот Minecraft. Нажми «Сохранить».', 'info');
    } catch (error) { this.notify(error.message, 'error'); }
  }

  async choosePanorama() {
    try {
      const result = await call(vibe.settings.choosePanorama());
      if (result?.cancelled) return;
      this.panoramaData = result.data || '';
      this.settings = { ...this.settings, panorama: result.path || '' };
      if (this.panoramaPreview) this.panoramaPreview.style.backgroundImage = `url("${this.panoramaData}")`;
      applyPanorama(this.panoramaData);
      this.notify('Панорама выбрана. Нажми «Сохранить».', 'info');
    } catch (error) { this.notify(error.message, 'error'); }
  }

  apply(settings, appInfo = this.appInfo) {
    this.settings = settings;
    this.appInfo = appInfo;
    this.gameDir.value = settings.gameDir || '';
    this.gameDirEcho.textContent = settings.gameDir || '—';
    this.memoryMb.value = settings.memoryMb || 4096;
    this.memoryRange.value = Math.min(16384, settings.memoryMb || 4096);
    this.syncMemoryFill();
    document.getElementById('autoDownloadJava').checked = settings.autoDownloadJava !== false;
    this.javaMode.value = settings.autoJava === false ? 'manual' : 'auto';
    this.javaPath.value = settings.javaPath || '';
    this.updateJavaMode();
    document.getElementById('dataRoot').textContent = appInfo?.dataRoot || '—';
    applyTheme(settings);
    this.syncThemeCards();
    const theme = THEMES[settings.theme] || THEMES.vibe;
    this.accentColor.value = settings.accent || theme.accent;
    document.getElementById('accentValue').textContent = (settings.accent || theme.accent).toUpperCase();
    const glassMode = settings.glassMode || (settings.glass === false ? 'off' : 'soft');
    document.getElementById('glassPreset').value = glassMode;
    document.getElementById('reduceMotionToggle').checked = Boolean(settings.reduceMotion);
    document.getElementById('compactToggle').checked = Boolean(settings.compactMode);
    document.getElementById('updateRepo').value = settings.updateRepo || '';
    this.refreshPanorama(settings.panorama);
  }

  async refreshPanorama() {
    try {
      const result = await call(vibe.settings.panorama());
      this.panoramaData = result?.data || '';
      if (this.panoramaPreview) this.panoramaPreview.style.backgroundImage = this.panoramaData ? `url("${this.panoramaData}")` : '';
      applyPanorama(this.panoramaData);
    } catch {}
  }

  setAccount(user) {
    document.getElementById('settingsAccountName').textContent = user?.username || 'Гость';
    const type = document.getElementById('settingsAccountType');
    const microsoft = user?.provider === 'microsoft';
    const uuid = document.getElementById('settingsAccountUuid');
    if (type) type.textContent = user
      ? microsoft ? 'Microsoft · лицензия проверена' : user.provider === 'elyby' ? 'Ely.by · authlib-injector' : 'VibeLauncher · offline'
      : 'не авторизован';
    if (uuid) uuid.textContent = microsoft ? `UUID: ${user.uuid}` : '';
  }

  setManifest(state) {
    const element = document.getElementById('manifestInfo');
    if (!element) return;
    element.textContent = state.versionFetchedAt
      ? `${formatDateTime(state.versionFetchedAt)} · ${state.versions.length} версий · ${state.versionSource}`
      : 'ещё не загружен';
  }

  updateJavaMode() {
    const manual = this.javaMode.value === 'manual';
    this.javaPathField.classList.toggle('dimmed', !manual);
    this.javaPath.disabled = !manual;
    document.getElementById('browseJava').disabled = !manual;
    if (!manual) this.javaPath.value = '';
  }

  async chooseGameDir() {
    try {
      const result = await call(vibe.settings.chooseGameDir());
      if (!result.cancelled) {
        this.gameDir.value = result.path;
        this.gameDirEcho.textContent = result.path;
      }
    } catch (error) { this.notify(error.message, 'error'); }
  }

  async chooseJava() {
    try {
      const result = await call(vibe.settings.chooseJava());
      if (result.cancelled) return;
      this.javaPath.value = result.path;
      this.javaMode.value = 'manual';
      this.updateJavaMode();
      this.notify(`Java ${result.java.major} выбрана`, 'info');
    } catch (error) { this.notify(error.message, 'error'); }
  }

  renderJava() {
    const list = document.getElementById('javaList');
    list.replaceChildren();
    if (!this.javaList.length) {
      list.textContent = 'Java не найдена. Лаунчер может скачать Temurin JRE автоматически.';
      return;
    }
    for (const runtime of this.javaList) {
      const item = document.createElement('div');
      item.className = `java-item${this.javaPath.value === runtime.path ? ' selected' : ''}`;
      item.title = runtime.path;
      item.addEventListener('click', () => {
        this.javaPath.value = runtime.path;
        this.javaMode.value = 'manual';
        this.updateJavaMode();
        this.renderJava();
      });
      const left = document.createElement('div');
      const strong = document.createElement('strong');
      strong.textContent = `Java ${runtime.major}`;
      const version = document.createElement('span');
      version.textContent = runtime.version;
      left.append(strong, version);
      const code = document.createElement('code');
      code.textContent = runtime.path;
      item.append(left, code);
      list.append(item);
    }
  }

  async detectJava() {
    const button = document.getElementById('detectJava');
    button.disabled = true;
    document.getElementById('javaList').textContent = 'Поиск Java…';
    try {
      const data = await call(vibe.settings.detectJava());
      this.javaList = data.java || [];
      this.renderJava();
      this.notify(`Найдено Java: ${this.javaList.length}`, this.javaList.length ? 'info' : 'warn');
    } catch (error) {
      document.getElementById('javaList').textContent = error.message;
      this.notify(error.message, 'error');
    } finally { button.disabled = false; }
  }

  async save() {
    if (this.busy) return;
    clearTimeout(this.persistTimer);
    this.persistTimer = null;
    this.busy = true;
    const button = document.getElementById('saveSettings');
    button.disabled = true;
    try {
      const settings = await this.onSaved?.({
        gameDir: this.gameDir.value,
        memoryMb: Number(this.memoryMb.value),
        autoJava: this.javaMode.value === 'auto',
        javaPath: this.javaMode.value === 'manual' ? this.javaPath.value : '',
        autoDownloadJava: document.getElementById('autoDownloadJava').checked,
        theme: this.settings?.theme || 'vibe',
        accent: this.settings?.accent || '',
        glassMode: document.getElementById('glassPreset').value,
        glass: document.getElementById('glassPreset').value !== 'off',
        reduceMotion: document.getElementById('reduceMotionToggle').checked,
        compactMode: document.getElementById('compactToggle').checked,
        panorama: this.settings?.panorama || '',
        updateRepo: document.getElementById('updateRepo').value.trim(),
      });
      if (settings) this.apply(settings);
      this.notify('Настройки сохранены', 'info');
    } catch (error) {
      this.notify(error.message, 'error');
    } finally {
      this.busy = false;
      button.disabled = false;
    }
  }

  async openData() {
    try { await call(vibe.app.openDataFolder()); } catch (error) { this.notify(error.message, 'error'); }
  }
}

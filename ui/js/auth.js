import { call, vibe } from './api.js';

export class AuthView {
  constructor({ onAuthenticated, onError }) {
    this.onAuthenticated = onAuthenticated;
    this.onError = onError;
    this.mode = 'login';
    this.provider = 'local';
    this.busy = false;
    this.overlay = document.getElementById('authOverlay');
    this.form = document.getElementById('authForm');
    this.username = document.getElementById('authUsername');
    this.password = document.getElementById('authPassword');
    this.confirm = document.getElementById('authConfirm');
    this.confirmField = document.getElementById('authConfirmField');
    this.errorBox = document.getElementById('authError');
    this.submit = document.getElementById('authSubmit');
    this.loginTab = document.getElementById('authLoginTab');
    this.registerTab = document.getElementById('authRegisterTab');
    this.tabs = document.getElementById('authTabs');
    this.providerLocal = document.getElementById('authProviderLocal');
    this.providerEly = document.getElementById('authProviderEly');
    this.providerMicrosoft = document.getElementById('authProviderMicrosoft');
    this.eyebrow = document.getElementById('authEyebrow');
    this.heading = document.getElementById('authHeading');
    this.subtitle = document.getElementById('authSubtitle');
    this.usernameLabel = document.getElementById('authUsernameLabel');
    this.passwordLabel = document.getElementById('authPasswordLabel');
    this.hint = document.getElementById('authHint');
    this.note = document.getElementById('authNote');
    this.statusBox = document.getElementById('authStatus');
    this.cancelButton = document.getElementById('authCancel');
    this.msHelp = document.getElementById('authMsHelp');
    this.msCallbackUrl = document.getElementById('authMsCallbackUrl');
    this.msCallbackSubmit = document.getElementById('authMsCallbackSubmit');
    this.recent = document.getElementById('authRecent');
    this.recentList = document.getElementById('authRecentList');

    this.loginTab.addEventListener('click', () => this.setMode('login'));
    this.registerTab.addEventListener('click', () => this.setMode('register'));
    this.providerLocal.addEventListener('click', () => this.setProvider('local'));
    this.providerEly.addEventListener('click', () => this.setProvider('elyby'));
    this.providerMicrosoft.addEventListener('click', () => this.setProvider('microsoft'));
    this.cancelButton.addEventListener('click', async () => {
      try { await call(vibe.auth.microsoftCancel()); } catch (error) { this.showError(error.message); }
    });
    this.msCallbackSubmit?.addEventListener('click', () => this.submitManualCallback());
    this.msCallbackUrl?.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        this.submitManualCallback();
      }
    });
    this.form.addEventListener('submit', (event) => {
      event.preventDefault();
      this.submitForm();
    });
    this.overlay.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') event.preventDefault();
    });
    this.render();
    this.loadRecentSessions();
    vibe.on('auth:microsoft-progress', (progress) => {
      if (!this.isMicrosoft()) return;
      this.statusBox.textContent = progress?.message || 'Авторизация Microsoft…';
      this.statusBox.classList.remove('hidden');
    });
  }

  isEly() {
    return this.provider === 'elyby';
  }

  isMicrosoft() {
    return this.provider === 'microsoft';
  }

  setMode(mode) {
    this.mode = mode === 'register' ? 'register' : 'login';
    this.render();
  }

  setProvider(provider) {
    this.provider = ['elyby', 'microsoft'].includes(provider) ? provider : 'local';
    if (this.isEly() || this.isMicrosoft()) this.mode = 'login';
    if (this.msCallbackUrl) this.msCallbackUrl.value = '';
    this.render();
  }

  updateMsHelp() {
    this.msHelp?.classList.toggle('hidden', !this.isMicrosoft() || !this.busy);
    if (this.msCallbackSubmit) this.msCallbackSubmit.disabled = !this.isMicrosoft() || !this.busy;
  }

  render() {
    const ely = this.isEly();
    const microsoft = this.isMicrosoft();
    const register = !ely && !microsoft && this.mode === 'register';
    this.providerLocal.classList.toggle('active', !ely && !microsoft);
    this.providerEly.classList.toggle('active', ely);
    this.providerMicrosoft.classList.toggle('active', microsoft);
    this.tabs.classList.toggle('hidden', ely || microsoft);
    this.loginTab.classList.toggle('active', !register);
    this.registerTab.classList.toggle('active', register);
    this.confirmField.classList.toggle('hidden', !register);
    this.confirm.required = register;
    this.username.maxLength = ely ? 64 : 16;
    this.username.required = !microsoft;
    this.password.required = !microsoft;
    this.username.disabled = microsoft;
    this.password.disabled = microsoft;
    this.confirm.disabled = !register;
    this.username.closest('.field').classList.toggle('hidden', microsoft);
    this.password.closest('.field').classList.toggle('hidden', microsoft);
    this.statusBox.classList.toggle('hidden', !microsoft || !this.statusBox.textContent);
    this.usernameLabel.textContent = ely ? 'Ник или e-mail' : 'Логин';
    this.passwordLabel.textContent = ely ? 'Пароль Ely.by' : 'Пароль';
    this.username.placeholder = ely ? 'Ник или e-mail на Ely.by' : '';
    this.password.placeholder = ely ? 'Пароль или пароль:код 2FA' : '';
    this.eyebrow.textContent = microsoft ? 'VIBELAUNCHER / MICROSOFT' : ely ? 'VIBELAUNCHER / ELY.BY' : 'VIBELAUNCHER / LOCAL';
    this.heading.textContent = microsoft ? 'Вход в Minecraft' : ely ? 'Вход через Ely.by' : register ? 'Создай аккаунт' : 'С возвращением';
    this.subtitle.textContent = microsoft ? 'Официальная авторизация Microsoft и Xbox Live' : ely ? 'Аккаунт Ely.by + authlib-injector' : 'Локальная система аккаунтов';
    this.hint.classList.toggle('hidden', !ely);
    this.hint.textContent = ely ? 'Если включена 2FA, введите пароль в формате «пароль:код». Для игры на серверах Ely.by автоматически подключается authlib-injector.' : '';
    this.note.textContent = microsoft
      ? 'Откроется системный браузер для входа в Microsoft. После этого VibeLauncher проверит Xbox Live, лицензию Minecraft Java Edition и игровой профиль. Пароль и токены не передаются интерфейсу.'
      : ely
      ? 'VibeLauncher входит в Ely.by по протоколу Yggdrasil и добавляет authlib-injector в запуск Minecraft. Пароль не сохраняется — только access-токен сессии. Аккаунт создаётся на ely.by.'
      : 'Аккаунты VibeLauncher независимы и не связаны с Microsoft. Для игры на серверах Ely.by выберите вход через Ely.by.';
    this.submit.textContent = this.busy
      ? (microsoft ? 'Авторизация…' : ely ? 'Вход через Ely.by…' : register ? 'Создание…' : 'Вход…')
      : (microsoft ? 'Войти через Microsoft' : ely ? 'Войти через Ely.by' : register ? 'Создать аккаунт' : 'Войти');
    this.password.autocomplete = register ? 'new-password' : 'current-password';
    this.cancelButton.classList.toggle('hidden', !this.busy || !microsoft);
    this.updateMsHelp();
    this.hideError();
  }

  show() {
    this.overlay.classList.remove('hidden');
    this.loadRecentSessions();
    if (this.isMicrosoft()) this.providerMicrosoft.focus();
    else this.username.focus();
  }

  async loadRecentSessions() {
    try {
      const result = await call(vibe.auth.recentSessions());
      this.recentList.replaceChildren();
      for (const session of result.sessions) {
        const provider = session.provider === 'microsoft' ? 'microsoft'
          : session.provider === 'elyby' ? 'elyby' : 'local';
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'auth-recent-item';
        button.innerHTML = '<span class="auth-recent-avatar"></span><span class="auth-recent-copy"><strong></strong><small></small></span><span class="auth-recent-action"></span>';
        button.querySelector('.auth-recent-avatar').textContent = session.username.slice(0, 1).toUpperCase();
        button.querySelector('.auth-recent-copy strong').textContent = session.username;
        const label = provider === 'microsoft' ? 'Microsoft' : provider === 'elyby' ? 'Ely.by' : 'Автономный';
        const date = session.lastLoginAt ? new Date(session.lastLoginAt).toLocaleDateString('ru-RU') : '';
        button.querySelector('.auth-recent-copy small').textContent = [label, date].filter(Boolean).join(' · ');
        button.querySelector('.auth-recent-action').textContent = provider === 'local' ? 'Войти →' : 'Продолжить →';
        button.addEventListener('click', () => this.resumeRecent(session, provider));
        this.recentList.append(button);
      }
      this.recent.classList.toggle('hidden', result.sessions.length === 0);
    } catch (error) {
      this.showError(error.message);
    }
  }

  async resumeRecent(session, provider) {
    this.setProvider(provider);
    this.username.value = session.username;
    if (provider === 'local') {
      this.password.focus();
      this.showError('Введите пароль автономного аккаунта. Пароли не сохраняются.');
      return;
    }
    if (provider === 'elyby') {
      this.password.focus();
      try {
        const result = await call(vibe.auth.restoreProvider(provider));
        if (result.user) {
          this.hide();
          this.onAuthenticated?.(result.user, provider);
          return;
        }
      } catch (error) {
        this.showError(error.message);
        return;
      }
      this.showError('Сохранённая сессия Ely.by недоступна. Введите пароль для повторного входа.');
      return;
    }
    this.setBusy(true);
    this.statusBox.textContent = 'Проверяем сохранённую сессию Microsoft…';
    this.statusBox.classList.remove('hidden');
    try {
      const result = await call(vibe.auth.restoreProvider(provider));
      if (result.user) {
        this.hide();
        this.onAuthenticated?.(result.user, provider);
      } else {
        this.setBusy(false);
        await this.submitForm();
      }
    } catch (error) {
      this.showError(error.message);
    } finally {
      this.setBusy(false);
    }
  }

  hide() {
    this.overlay.classList.add('hidden');
  }

  isOpen() {
    return !this.overlay.classList.contains('hidden');
  }

  showError(message) {
    this.errorBox.textContent = message;
    this.errorBox.classList.remove('hidden');
  }

  hideError() {
    this.errorBox.textContent = '';
    this.errorBox.classList.add('hidden');
  }

  setBusy(value) {
    this.busy = value;
    this.submit.disabled = value;
    this.providerLocal.disabled = value;
    this.providerEly.disabled = value;
    this.providerMicrosoft.disabled = value;
    this.cancelButton.classList.toggle('hidden', !value || !this.isMicrosoft());
    this.updateMsHelp();
    const ely = this.isEly();
    const microsoft = this.isMicrosoft();
    const register = !ely && this.mode === 'register';
    this.submit.textContent = value
      ? (microsoft ? 'Авторизация…' : ely ? 'Вход через Ely.by…' : register ? 'Создание…' : 'Вход…')
      : (microsoft ? 'Войти через Microsoft' : ely ? 'Войти через Ely.by' : register ? 'Создать аккаунт' : 'Войти');
  }

  async submitForm() {
    if (this.busy) return;
    this.hideError();
    if (this.isMicrosoft()) {
      if (this.msCallbackUrl) this.msCallbackUrl.value = '';
      this.setBusy(true);
      this.statusBox.textContent = 'Подключение к Microsoft…';
      this.statusBox.classList.remove('hidden');
      try {
        const result = await call(vibe.auth.microsoftLogin());
        this.hide();
        this.onAuthenticated?.(result.user, 'microsoft');
      } catch (error) {
        this.showError(error.message);
        this.onError?.(error);
      } finally {
        this.setBusy(false);
      }
      return;
    }
    const username = this.username.value.trim();
    const password = this.password.value;
    if (!username || !password) {
      this.showError(this.isEly() ? 'Введите ник/e-mail и пароль Ely.by.' : 'Введите логин и пароль.');
      return;
    }
    if (!this.isEly() && this.mode === 'register' && password !== this.confirm.value) {
      this.showError('Пароли не совпадают.');
      return;
    }
    this.setBusy(true);
    try {
      const result = this.isEly()
        ? await call(vibe.auth.elybyLogin({ username, password }))
        : this.mode === 'register'
          ? await call(vibe.auth.register({ username, password }))
          : await call(vibe.auth.login({ username, password }));
      const user = result.user;
      this.password.value = '';
      this.confirm.value = '';
      this.hide();
      this.onAuthenticated?.(user, this.isEly() ? 'elyby' : this.mode);
    } catch (error) {
      this.showError(error.message);
      if (this.isEly()) this.password.focus();
      this.onError?.(error);
    } finally {
      this.setBusy(false);
    }
  }

  async submitManualCallback() {
    if (!this.busy || !this.isMicrosoft()) return;
    const url = this.msCallbackUrl?.value.trim() || '';
    if (!url) {
      this.showError('Вставьте ссылку из адресной строки браузера.');
      return;
    }
    this.hideError();
    if (this.msCallbackSubmit) this.msCallbackSubmit.disabled = true;
    try {
      const result = await call(vibe.auth.microsoftCallback({ url }));
      if (result?.user) {
        this.hide();
        this.onAuthenticated?.(result.user, 'microsoft');
        return;
      }
      this.statusBox.textContent = 'Ссылка Microsoft принята, завершаем вход…';
      this.statusBox.classList.remove('hidden');
      if (this.msCallbackUrl) this.msCallbackUrl.value = '';
    } catch (error) {
      this.showError(error.message);
    } finally {
      this.updateMsHelp();
    }
  }

  resetForLogout() {
    this.provider = 'local';
    this.mode = 'login';
    this.username.value = '';
    this.password.value = '';
    this.confirm.value = '';
    this.statusBox.textContent = '';
    this.statusBox.classList.add('hidden');
    this.render();
    this.show();
  }
}

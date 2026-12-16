import { call, vibe } from './api.js';

export class SkinView {
  constructor({ notify, user, store, onSkinChanged }) {
    this.notify = notify;
    this.user = user;
    this.store = store;
    this.onSkinChanged = onSkinChanged;
    this.skins = [];
    this.accountSkin = null;
    this.grid = document.getElementById('skinGrid');
    this.empty = document.getElementById('skinEmpty');
    this.variant = document.getElementById('skinVariant');
    this.hint = document.getElementById('skinAccountHint');
    document.getElementById('skinImport').addEventListener('click', () => this.importSkin());
    document.getElementById('skinImportEmpty').addEventListener('click', () => this.importSkin());
    this.grid.addEventListener('click', (event) => {
      const button = event.target.closest('[data-skin-action]');
      if (!button) return;
      const skin = this.skins.find((entry) => entry.id === button.dataset.skinId);
      if (!skin) return;
      if (button.dataset.skinAction === 'apply') this.applySkin(skin);
      if (button.dataset.skinAction === 'remove') this.removeSkin(skin);
    });
    this.render();
  }

  setUser(user) {
    this.user = user;
    if (!['elyby', 'microsoft'].includes(user?.provider)) this.accountSkin = null;
    this.render();
  }

  async show() {
    await this.refresh();
  }

  async refresh() {
    try {
      const versionId = this.store?.get?.().selectedId || '';
      const [result, account] = await Promise.all([
        call(vibe.skins.list()),
        call(vibe.skins.account({ versionId })),
      ]);
      this.skins = result.skins;
      this.accountSkin = ['elyby', 'microsoft'].includes(this.user?.provider) ? account.skin : null;
      this.render();
    } catch (error) {
      this.notify(error.message, 'error');
    }
  }

  render() {
    const microsoft = this.user?.provider === 'microsoft';
    const elyby = this.user?.provider === 'elyby';
    const logged = Boolean(this.user);
    this.hint.textContent = !logged
      ? 'Войдите в аккаунт, чтобы установить скин.'
      : elyby
        ? 'Скин Ely.by уже привязан к аккаунту. Мод не обязателен: Ely.by отдаёт его через authlib-injector.'
        : microsoft
          ? 'Скин будет установлен на текущий Microsoft-профиль через Minecraft Services.'
          : 'Локальный скин будет загружаться модом CustomSkinLoader в выбранной сборке. Если загрузчика нет, лаунчер поставит Fabric (или Forge).';
    this.empty.classList.toggle('hidden', this.skins.length > 0 || Boolean(this.accountSkin));
    this.grid.replaceChildren();
    const entries = this.accountSkin ? [this.accountSkin, ...this.skins] : this.skins;
    for (const skin of entries) {
      const account = Boolean(skin.account);
      const card = document.createElement('article');
      card.className = `skin-card${account ? ' skin-card-account' : ''}`;
      const preview = document.createElement('div');
      preview.className = 'skin-image-wrap';
      const image = document.createElement('img');
      image.className = 'skin-image';
      image.src = skin.image;
      image.alt = `Текстура скина: ${skin.name}`;
      preview.append(image);

      const info = document.createElement('div');
      info.className = 'skin-card-info';
      const name = document.createElement('strong');
      name.textContent = skin.name;
      const dimensions = document.createElement('small');
      dimensions.textContent = account
        ? `${skin.provider === 'elyby' ? 'Ely.by' : 'Microsoft'} · скин аккаунта`
        : `${skin.width} × ${skin.height} PNG`;
      const actions = document.createElement('div');
      actions.className = 'skin-card-actions';
      if (account) {
        const current = document.createElement('button');
        current.type = 'button'; current.className = 'btn btn-secondary btn-small';
        current.textContent = 'На аккаунте'; current.disabled = true;
        actions.append(current);
      } else {
        actions.append(
          this.actionButton(microsoft ? 'Установить' : 'В игру', 'apply', skin.id, !logged),
          this.actionButton('Удалить', 'remove', skin.id, false),
        );
      }
      info.append(name, dimensions, actions);
      card.append(preview, info);
      this.grid.append(card);
    }
  }

  actionButton(label, action, id, disabled) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `btn ${action === 'apply' ? 'btn-play' : 'btn-secondary'}`;
    button.textContent = label;
    button.dataset.skinAction = action;
    button.dataset.skinId = id;
    button.disabled = disabled;
    return button;
  }

  async importSkin() {
    try {
      const result = await call(vibe.skins.import());
      if (result.cancelled) return;
      this.skins.unshift(result.skin);
      this.render();
      this.onSkinChanged?.();
      this.notify(`Скин «${result.skin.name}» добавлен.`, 'info');
    } catch (error) {
      this.notify(error.message, 'error');
    }
  }

  async applySkin(skin) {
    if (this.user?.provider !== 'microsoft') {
      await this.installLocalSkin(skin);
      return;
    }
    try {
      await call(vibe.skins.apply(skin.id, this.variant.value));
      this.notify(`Скин «${skin.name}» установлен в Minecraft-профиль.`, 'info');
      this.onSkinChanged?.();
    } catch (error) {
      this.notify(error.message, 'error');
    }
  }

  async installLocalSkin(skin) {
    const state = this.store?.get?.();
    const versionId = state?.selectedId;
    if (!versionId) { this.notify('Сначала выберите установленную сборку', 'warn'); return; }
    if (!state.installedIds?.has(versionId)) { this.notify('Сначала установите выбранную версию Minecraft', 'warn'); return; }
    this.notify(`Ставим скин-мод в ${versionId}…`, 'info');
    try {
      const result = await call(vibe.skins.installMod({ versionId, skinId: skin.id, variant: this.variant.value }));
      this.notify(`Скин «${skin.name}» будет загружаться в ${result.versionId} (${result.loader}).`, 'info');
      this.onSkinChanged?.();
    } catch (error) {
      this.notify(error.message, 'error');
    }
  }

  async removeSkin(skin) {
    if (!window.confirm(`Удалить скин «${skin.name}» с этого компьютера?`)) return;
    try {
      await call(vibe.skins.remove(skin.id));
      this.skins = this.skins.filter((entry) => entry.id !== skin.id);
      this.render();
      this.onSkinChanged?.();
      this.notify(`Скин «${skin.name}» удалён.`, 'info');
    } catch (error) {
      this.notify(error.message, 'error');
    }
  }
}

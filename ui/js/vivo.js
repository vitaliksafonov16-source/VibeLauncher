import { call, formatBytes, vibe } from './api.js';

const INPUT_HINT = 'Опишите сборку словами или вставьте список модов (по одному в строке / через запятую). VivoAsst сам определит формат: список собирается сразу, для описания нужна скачанная модель.';
const CHAT_PLACEHOLDER = 'Например: Виво, разбери ошибку из логов или расскажи о новостях Minecraft…';
const CHAT_PLACEHOLDER_NO_MODEL = 'Скачайте модель VivoAsst, чтобы общаться с Виво в чате…';
const CHAT_EMPTY_TEXT = 'Виво готов ответить. Вопросы и ответы остаются на этом компьютере.';

export class VivoView {
  constructor({ store, notify, navigate } = {}) {
    this.store = store;
    this.notify = notify || (() => {});
    this.navigate = navigate || (() => {});
    this.status = null;
    this.busy = false;
    this.downloading = false;
    this.chatBusy = false;
    this.chatHistory = [];
    this.pendingChatBody = null;
    this.targetsSignature = '';
    this.installMap = new Map();
    this.statusBadge = document.getElementById('vivoStatusBadge');
    this.modelName = document.getElementById('vivoModelName');
    this.modelMeta = document.getElementById('vivoModelMeta');
    this.runtimeMeta = document.getElementById('vivoRuntimeMeta');
    this.statusText = document.getElementById('vivoStatusText');
    this.statusBar = document.getElementById('vivoProgressBar');
    this.downloadBtn = document.getElementById('vivoDownload');
    this.target = document.getElementById('vivoTarget');
    this.loader = document.getElementById('vivoLoader');
    this.count = document.getElementById('vivoCount');
    this.input = document.getElementById('vivoInput');
    this.generateBtn = document.getElementById('vivoGenerate');
    this.buildStatus = document.getElementById('vivoBuildStatus');
    this.buildBar = document.getElementById('vivoBuildBar');
    this.result = document.getElementById('vivoResult');
    this.chatMessages = document.getElementById('vivoChatMessages');
    this.chatEmpty = document.getElementById('vivoChatEmpty');
    this.chatInput = document.getElementById('vivoChatInput');
    this.chatSend = document.getElementById('vivoChatSend');
    this.chatClear = document.getElementById('vivoChatClear');
    this.chatLogs = document.getElementById('vivoChatLogs');
    this.bind();
    vibe.on?.('vivo:progress', (data) => this.onProgress(data));
    store?.subscribe((state) => this.updateTargets(state));
    if (this.modelName) this.modelName.textContent = 'Qwen2.5-1.5B-Instruct · Q4_K_M';
    if (this.statusText) this.statusText.textContent = 'Проверяем модель и движок…';
  }

  bind() {
    document.getElementById('vivoRefresh')?.addEventListener('click', () => this.refreshStatus());
    this.downloadBtn?.addEventListener('click', () => this.download());
    this.generateBtn?.addEventListener('click', () => this.generate());
    this.target?.addEventListener('change', () => {
      this.syncLoaderForTarget();
      this.updateGenerateState();
    });
    this.input?.addEventListener('input', () => this.updateGenerateState());
    this.count?.addEventListener('input', () => this.updateGenerateState());
    this.loader?.addEventListener('change', () => this.updateGenerateState());
    if (this.input) this.input.placeholder = INPUT_HINT;

    this.chatSend?.addEventListener('click', () => this.sendChat());
    this.chatClear?.addEventListener('click', () => this.clearChat());
    this.chatInput?.addEventListener('input', () => this.updateChatState());
    this.chatInput?.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault();
        this.sendChat();
      }
    });
    for (const chip of document.querySelectorAll('.vivo-chat-chip[data-prompt]')) {
      chip.addEventListener('click', () => {
        if (!this.chatInput || this.chatBusy) return;
        this.chatInput.value = chip.dataset.prompt || '';
        this.updateChatState();
        this.sendChat();
      });
    }
    this.updateGenerateState();
    this.updateChatState();
  }

  async show() {
    this.updateTargets(this.store.get(), true);
    await this.refreshStatus();
  }

  updateTargets(state, force = false) {
    if (!this.target) return;
    const installed = [...(state.installedIds || [])]
      .map((id) => (state.versions || []).find((version) => version.id === id))
      .filter(Boolean);
    this.installMap = new Map(installed.map((version) => [version.id, version]));
    const signature = `${installed.map((v) => `${v.id}:${v.name || ''}:${v.kind || ''}:${v.loader || ''}:${v.baseVersion || ''}`).join(',')}|${state.selectedId || ''}`;
    if (!force && signature === this.targetsSignature) return;
    this.targetsSignature = signature;
    const current = this.target.value;
    this.target.replaceChildren();
    if (!installed.length) {
      const option = document.createElement('option');
      option.value = '';
      option.textContent = 'Нет установленных версий';
      this.target.append(option);
      this.target.disabled = true;
      this.syncLoaderForTarget();
      this.updateGenerateState();
      return;
    }
    this.target.disabled = false;
    for (const version of installed) {
      const option = document.createElement('option');
      option.value = version.id;
      const isBuild = version.kind === 'build';
      const loader = isBuild ? ` · ${version.loader || 'vanilla'}` : '';
      option.textContent = isBuild
        ? `${version.name || version.id} · MC ${version.baseVersion}${loader}`
        : `${version.name || version.id} · Minecraft ${version.id}`;
      this.target.append(option);
    }
    const preferred = [current, state.selectedId, installed[0].id].find((id) => installed.some((version) => version.id === id));
    this.target.value = preferred || installed[0].id;
    this.syncLoaderForTarget();
    this.updateGenerateState();
  }

  syncLoaderForTarget() {
    const version = this.installMap.get(this.target?.value);
    if (!this.loader) return;
    const fixedLoader = version?.kind === 'build' && ['fabric', 'forge'].includes(version.loader);
    if (fixedLoader) this.loader.value = version.loader;
    this.loader.disabled = Boolean(fixedLoader);
  }

  updateGenerateState() {
    if (!this.generateBtn) return;
    const hasTarget = Boolean(this.target?.value);
    const hasInput = Boolean(this.input?.value.trim());
    this.generateBtn.disabled = this.busy || !hasTarget || !hasInput;
    if (!this.busy) {
      if (!hasTarget) this.buildStatus.textContent = 'Установите версию Minecraft или выберите готовую сборку.';
      else if (!hasInput) this.buildStatus.textContent = 'Опишите сборку или вставьте список модов.';
      else if (!this.status?.ready) this.buildStatus.textContent = 'Готово: список модов соберётся сразу. Для описания нужна модель VivoAsst.';
      else this.buildStatus.textContent = 'Готово к сборке — нажмите «Собрать сборку».';
    }
  }

  updateChatState() {
    if (!this.chatSend) return;
    const ready = Boolean(this.status?.ready);
    const hasInput = Boolean(this.chatInput?.value.trim());
    this.chatSend.disabled = this.chatBusy || !hasInput || !ready;
    this.chatSend.textContent = this.chatBusy ? 'Думает…' : 'Отправить';
    if (this.chatInput) {
      this.chatInput.disabled = this.chatBusy;
      this.chatInput.placeholder = ready ? CHAT_PLACEHOLDER : CHAT_PLACEHOLDER_NO_MODEL;
    }
  }

  renderStatus() {
    const status = this.status || {};
    const model = status.model || {};
    const installed = Boolean(model.installed);
    const downloading = this.downloading || Boolean(status.downloading);
    const runtime = Boolean(status.runtimeAvailable);
    if (this.statusBadge) {
      if (status.ready) {
        this.statusBadge.textContent = 'ГОТОВ';
        this.statusBadge.className = 'vivo-badge ready';
      } else if (downloading) {
        this.statusBadge.textContent = 'ЗАГРУЗКА';
        this.statusBadge.className = 'vivo-badge busy';
      } else if (!runtime) {
        this.statusBadge.textContent = 'НЕТ ДВИЖКА';
        this.statusBadge.className = 'vivo-badge error';
      } else {
        this.statusBadge.textContent = 'НУЖНА МОДЕЛЬ';
        this.statusBadge.className = 'vivo-badge warn';
      }
    }
    if (this.modelName) this.modelName.textContent = `${model.name || 'Qwen2.5-1.5B-Instruct'} · ${model.quantization || 'Q4_K_M'}`;
    if (this.modelMeta) {
      this.modelMeta.textContent = `${model.parameters || '1.5B'} параметров · ${formatBytes(model.size || 0)} · лицензия ${model.license || 'Apache-2.0'}${installed ? ' · скачана' : ''}`;
    }
    if (this.runtimeMeta) {
      const info = status.runtime || {};
      this.runtimeMeta.textContent = runtime
        ? `Движок: ${info.name || 'llama.cpp'} ${info.version || ''} (${info.license || 'MIT'}) · работает локально без интернета`
        : 'Движок llama.cpp не найден — переустановите VibeLauncher.';
    }
    const received = Number(model.received) || 0;
    const total = Number(model.size) || 1;
    const percent = installed ? 100 : Math.max(0, Math.min(100, (received / total) * 100));
    if (this.statusBar) this.statusBar.style.width = `${percent.toFixed(1)}%`;
    if (this.statusText) {
      if (status.ready) this.statusText.textContent = 'Модель и движок готовы. Можно собирать сборки и общаться с Виво в чате.';
      else if (downloading) this.statusText.textContent = `Скачиваем VivoAsst: ${formatBytes(received)} из ${formatBytes(total)} (${percent.toFixed(1)}%)`;
      else if (!runtime) this.statusText.textContent = 'Компонент запуска модели отсутствует в установке.';
      else if (received > 0) this.statusText.textContent = `Загрузка была прервана (${formatBytes(received)} из ${formatBytes(total)}). Нажмите «Скачать модель», чтобы начать заново.`;
      else this.statusText.textContent = 'Модель не скачана. Если вы пропустили галочку в установщике, скачайте её здесь — один раз, около 1.1 ГБ.';
    }
    if (this.downloadBtn) {
      this.downloadBtn.hidden = installed || !runtime;
      this.downloadBtn.disabled = downloading || !runtime;
      this.downloadBtn.textContent = downloading ? `Загрузка… ${percent.toFixed(0)}%` : 'Скачать модель (~1.1 ГБ)';
    }
    this.updateGenerateState();
    this.updateChatState();
  }

  async refreshStatus() {
    try {
      this.status = await call(vibe.vivo.status());
      this.renderStatus();
      return this.status;
    } catch (error) {
      if (this.statusText) this.statusText.textContent = error.message;
      if (this.statusBadge) {
        this.statusBadge.textContent = 'ОШИБКА';
        this.statusBadge.className = 'vivo-badge error';
      }
      return null;
    }
  }

  async download() {
    if (this.downloading) return;
    this.downloading = true;
    this.status = { ...(this.status || {}), downloading: true };
    this.renderStatus();
    try {
      this.status = await call(vibe.vivo.download());
      this.notify('VivoAsst готов к работе', 'info');
    } catch (error) {
      this.notify(error.message, 'error');
      if (this.statusText) this.statusText.textContent = error.message;
    } finally {
      this.downloading = false;
      await this.refreshStatus();
    }
  }

  onProgress(data) {
    if (!data) return;
    if (data.type === 'model-download') {
      if (this.status) {
        this.status.model = {
          ...(this.status.model || {}),
          received: data.received || this.status.model?.received || 0,
          installed: data.stage === 'done' ? true : Boolean(this.status.model?.installed),
        };
        this.renderStatus();
      }
      if (data.stage === 'done') setTimeout(() => this.refreshStatus(), 50);
      return;
    }
    if (data.type === 'chat') {
      if (!this.pendingChatBody) return;
      if (data.stage === 'streaming' && data.partial) {
        this.chatHasPartial = true;
        this.pendingChatBody.textContent = data.partial;
        this.pendingChatBody.parentElement?.classList.remove('pending');
        if (this.chatMessages) this.chatMessages.scrollTop = this.chatMessages.scrollHeight;
      } else if (data.stage === 'thinking' && !this.chatHasPartial) {
        this.pendingChatBody.textContent = data.message || 'Виво думает над ответом…';
      }
      return;
    }
    if (this.buildBar) this.buildBar.style.width = `${Math.max(0, Math.min(100, Number(data.percent) || 0))}%`;
    if (this.buildStatus) {
      const percent = Number.isFinite(Number(data.percent)) ? ` · ${Math.round(Number(data.percent))}%` : '';
      this.buildStatus.textContent = `${data.message || 'Собираем сборку…'}${percent}`;
    }
  }

  async generate() {
    if (this.busy) return;
    const input = this.input?.value.trim() || '';
    const versionId = this.target?.value || '';
    if (!input) { this.notify('Опишите сборку или вставьте список модов', 'warn'); return; }
    if (!versionId) { this.notify('Сначала выберите установленную версию или сборку', 'warn'); return; }
    this.busy = true;
    if (this.generateBtn) this.generateBtn.disabled = true;
    if (this.result) { this.result.hidden = true; this.result.replaceChildren(); }
    if (this.buildBar) this.buildBar.style.width = '2%';
    if (this.buildStatus) this.buildStatus.textContent = 'Передаём задачу VivoAsst…';
    this.input.disabled = true;
    this.target.disabled = true;
    try {
      const result = await call(vibe.vivo.build({
        input,
        versionId,
        loader: this.loader?.value || 'fabric',
        count: Math.max(2, Math.min(12, Number(this.count?.value) || 8)),
      }));
      if (this.buildBar) this.buildBar.style.width = '100%';
      if (this.buildStatus) this.buildStatus.textContent = `Сборка «${result.name}» готова: ${result.mods?.length || 0} модов.`;
      this.renderResult(result);
      this.notify(`Сборка «${result.name}» добавлена отдельной версией`, 'info');
      try {
        await this.store.loadVersions({ preferred: result.buildId });
      } catch {}
    } catch (error) {
      if (this.buildStatus) this.buildStatus.textContent = `Ошибка: ${error.message}`;
      this.notify(error.message, 'error');
    } finally {
      this.busy = false;
      this.input.disabled = false;
      this.target.disabled = !this.installMap?.size;
      this.updateGenerateState();
    }
  }

  appendChatMessage(role, text, { pending = false, error = false } = {}) {
    if (!this.chatMessages) return null;
    if (this.chatEmpty?.isConnected) this.chatEmpty.remove();
    const row = document.createElement('div');
    row.className = `vivo-chat-msg ${role}${pending ? ' pending' : ''}${error ? ' error' : ''}`;
    const who = document.createElement('span');
    who.className = 'vivo-chat-role';
    who.textContent = role === 'user' ? 'Вы' : 'Виво';
    const body = document.createElement('div');
    body.className = 'vivo-chat-text';
    body.textContent = text;
    row.append(who, body);
    this.chatMessages.append(row);
    this.chatMessages.scrollTop = this.chatMessages.scrollHeight;
    return body;
  }

  clearChat() {
    if (this.chatBusy) return;
    this.chatHistory = [];
    this.pendingChatBody = null;
    if (this.chatMessages) {
      this.chatMessages.replaceChildren();
      const empty = document.createElement('div');
      empty.id = 'vivoChatEmpty';
      empty.className = 'vivo-chat-empty';
      empty.textContent = CHAT_EMPTY_TEXT;
      this.chatMessages.append(empty);
      this.chatEmpty = empty;
    }
    if (this.chatInput) this.chatInput.value = '';
    this.updateChatState();
  }

  async sendChat(textOverride) {
    if (this.chatBusy || !this.chatInput) return;
    const message = String(textOverride ?? this.chatInput.value).trim();
    if (!message) return;
    if (!this.status?.ready) {
      this.notify('Скачайте модель VivoAsst, чтобы общаться с Виво', 'warn');
      return;
    }
    this.chatBusy = true;
    this.chatHasPartial = false;
    this.chatInput.value = '';
    this.updateChatState();
    this.appendChatMessage('user', message);
    const pendingBody = this.appendChatMessage('assistant', 'Виво думает над ответом…', { pending: true });
    this.pendingChatBody = pendingBody;
    try {
      const history = this.chatHistory.slice(-8);
      const result = await call(vibe.vivo.chat({
        message,
        history,
        includeLogs: this.chatLogs ? Boolean(this.chatLogs.checked) : true,
        instanceId: this.target?.value || '',
      }));
      const reply = String(result?.reply || '').trim() || 'Пустой ответ модели.';
      if (pendingBody) {
        pendingBody.textContent = reply;
        pendingBody.parentElement?.classList.remove('pending');
      }
      this.chatHistory.push({ role: 'user', content: message }, { role: 'assistant', content: reply });
      this.chatHistory = this.chatHistory.slice(-12);
    } catch (error) {
      if (pendingBody) {
        pendingBody.textContent = error.message || 'Не удалось получить ответ.';
        pendingBody.parentElement?.classList.remove('pending');
        pendingBody.parentElement?.classList.add('error');
      }
      this.notify(error.message || 'Ошибка чата', 'error');
    } finally {
      this.pendingChatBody = null;
      this.chatHasPartial = false;
      this.chatBusy = false;
      this.updateChatState();
      if (this.chatMessages) this.chatMessages.scrollTop = this.chatMessages.scrollHeight;
    }
  }

  renderResult(result) {
    if (!this.result) return;
    this.result.replaceChildren();
    const head = document.createElement('div');
    head.className = 'vivo-result-head';
    const title = document.createElement('strong');
    title.textContent = result.name || result.buildId;
    const meta = document.createElement('span');
    meta.textContent = `Minecraft ${result.baseVersion} · ${String(result.loader || '').toUpperCase()}${result.loaderVersion ? ` ${result.loaderVersion}` : ''} · ${result.mods?.length || 0} модов`;
    head.append(title, meta);
    this.result.append(head);

    const list = document.createElement('ul');
    list.className = 'vivo-result-list';
    for (const mod of result.mods || []) {
      const item = document.createElement('li');
      item.textContent = `${mod.title || mod.projectId || mod.filename}${mod.version ? ` · ${mod.version}` : ''}`;
      list.append(item);
    }
    if (list.children.length) this.result.append(list);
    if (result.skipped?.length) {
      const skipped = document.createElement('div');
      skipped.className = 'vivo-result-skipped';
      const label = document.createElement('strong');
      label.textContent = `Пропущено (${result.skipped.length}): `;
      skipped.append(label, document.createTextNode(result.skipped.slice(0, 6).map((item) => item.title || item.query).join(', ')));
      this.result.append(skipped);
    }
    const open = document.createElement('button');
    open.type = 'button';
    open.className = 'btn btn-secondary btn-small';
    open.textContent = 'Открыть «Мои сборки»';
    open.addEventListener('click', () => this.navigate('builds'));
    this.result.append(open);
    this.result.hidden = false;
  }
}

const invoke = window.__TAURI__?.core?.invoke;

const $ = (id) => document.getElementById(id);
let state = null;

function toast(message) {
  const el = $('toast');
  el.textContent = message;
  el.classList.remove('hidden');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => el.classList.add('hidden'), 3200);
}

async function call(command, args = {}) {
  if (!invoke) throw new Error('Tauri API недоступен. Запусти окно через cargo run / tauri dev.');
  return invoke(command, args);
}

function setTab(name) {
  document.querySelectorAll('.nav').forEach((item) => item.classList.toggle('active', item.dataset.tab === name));
  document.querySelectorAll('.view').forEach((view) => view.classList.toggle('active', view.dataset.view === name));
}

function renderList(element, items, renderEmpty, renderRow) {
  element.replaceChildren();
  if (!items?.length) {
    const empty = document.createElement('div');
    empty.className = 'empty';
    empty.textContent = renderEmpty;
    element.append(empty);
    return;
  }
  for (const item of items) element.append(renderRow(item));
}

function row(title, subtitle, tag) {
  const item = document.createElement('div');
  item.className = 'row';
  const left = document.createElement('div');
  const strong = document.createElement('strong');
  strong.textContent = title;
  const small = document.createElement('small');
  small.textContent = subtitle;
  left.append(strong, small);
  item.append(left);
  if (tag) {
    const badge = document.createElement('span');
    badge.className = 'tag';
    badge.textContent = tag;
    item.append(badge);
  }
  return item;
}

function render(data) {
  state = data;
  $('engine').textContent = data.engine || '—';
  $('version').textContent = data.version || '—';
  $('accountCount').textContent = data.accounts?.length ?? 0;
  $('versionCount').textContent = data.versions?.length ?? 0;
  $('dataRoot').textContent = data.dataRoot || '—';
  $('gameDir').textContent = data.gameDir || '—';
  $('gameDirInput').value = data.settings?.gameDir || data.gameDir || '';
  $('memoryInput').value = data.settings?.memoryMb || 4096;
  $('status').textContent = 'Rust core connected';

  renderList($('accountsList'), data.accounts, 'Локальных аккаунтов нет.', (account) =>
    row(account.username, `Последний вход: ${account.lastLoginAt || '—'}`, 'LOCAL'));
  renderList($('versionsList'), data.versions, 'Версии не найдены. Установи 4.0.0 и обнови.', (version) =>
    row(version.id, `${version.type} · ${version.releaseTime || '—'}`, version.installed ? 'INSTALLED' : 'LOCAL'));
  renderList($('javaList'), data.java, 'Java-рантаймы не найдены.', (runtime) =>
    row(runtime.name, runtime.path, 'JAVA'));
}

async function refresh() {
  try {
    render(await call('load_dashboard'));
  } catch (error) {
    $('status').textContent = error.message || String(error);
    toast(error.message || String(error));
  }
}

document.querySelectorAll('.nav').forEach((item) => item.addEventListener('click', () => setTab(item.dataset.tab)));
$('openData').addEventListener('click', () => call('open_path', { path: state?.dataRoot }).catch((e) => toast(e.message)));
$('openGame').addEventListener('click', () => call('open_path', { path: state?.gameDir }).catch((e) => toast(e.message)));
$('refreshAccounts').addEventListener('click', refresh);
$('refreshVersions').addEventListener('click', refresh);
$('refreshJava').addEventListener('click', refresh);

$('saveSettings').addEventListener('click', async () => {
  try {
    const settings = await call('save_settings', {
      patch: {
        gameDir: $('gameDirInput').value.trim(),
        memoryMb: Number($('memoryInput').value) || 4096,
      },
    });
    $('saveStatus').textContent = `Сохранено. Память: ${settings.memoryMb || 4096} МБ`;
    toast('Настройки сохранены');
  } catch (error) {
    $('saveStatus').textContent = error.message || String(error);
  }
});

document.querySelectorAll('[data-window]').forEach((button) => button.addEventListener('click', async () => {
  const action = button.dataset.window;
  const current = window.__TAURI__?.window?.getCurrentWindow?.();
  if (!current) return;
  if (action === 'minimize') await current.minimize();
  if (action === 'close') await current.close();
}));

refresh();

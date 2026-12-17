// Blocky motion layer. Mechanics (impact frame, ground slam, flash step,
// pixel dust) are reworked from scratch for VibeLauncher's pixel language.

let layer = null;

function reduced() {
  return document.body.classList.contains('reduce-motion')
    || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

function fxLayer() {
  if (layer && layer.isConnected) return layer;
  layer = document.getElementById('fxLayer');
  if (!layer) {
    layer = document.createElement('div');
    layer.id = 'fxLayer';
    layer.className = 'fx-layer';
    layer.setAttribute('aria-hidden', 'true');
    document.body.append(layer);
  }
  return layer;
}

function spawnDust(x, y, count = 5) {
  if (reduced() || !Number.isFinite(x) || !Number.isFinite(y)) return;
  const root = fxLayer();
  const colors = ['var(--accent-bright)', 'var(--accent)', 'var(--accent-2)'];
  for (let i = 0; i < count; i++) {
    const p = document.createElement('i');
    p.className = 'fx-dust';
    const angle = (Math.PI * 2 * i) / count + Math.random() * 0.6;
    const dist = 8 + Math.random() * 14;
    p.style.left = `${x - 2}px`;
    p.style.top = `${y - 2}px`;
    p.style.setProperty('--dx', `${Math.cos(angle) * dist}px`);
    p.style.setProperty('--dy', `${Math.sin(angle) * dist + 6}px`);
    p.style.setProperty('--s', i % 2 ? '2px' : '4px');
    p.style.setProperty('--c', colors[i % colors.length]);
    root.append(p);
    setTimeout(() => p.remove(), 480);
  }
}

function spawnSpark(x, y) {
  if (reduced()) return;
  const spark = document.createElement('i');
  spark.className = 'fx-spark';
  spark.style.left = `${x}px`;
  spark.style.top = `${y}px`;
  fxLayer().append(spark);
  setTimeout(() => spark.remove(), 320);
}

function restart(el, cls, ttl) {
  if (!el) return;
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
  setTimeout(() => el.classList.remove(cls), ttl);
}

function isRoundControl(target) {
  return target.closest('.btn, .nav-item, .content-tab, .settings-tab, .theme-card, .auth-provider, .auth-tab');
}

function impact(target, event) {
  if (reduced() || target.disabled) return;
  restart(target, 'fx-impact', 190);
  if (isRoundControl(target)) restart(target, 'fx-step', 250);
  const rect = target.getBoundingClientRect();
  const x = event.clientX || rect.left + rect.width / 2;
  const y = event.clientY || rect.top + rect.height / 2;
  spawnSpark(x, y);
  spawnDust(x, y, target.matches('.btn-play, .player-play') ? 8 : 4);
}

const IMPACT_SELECTOR = [
  '.btn', '.nav-item', '.quick-card', '.content-tab', '.settings-tab', '.theme-card',
  '.icon-btn', '.icon-ghost', '.player-btn', '.win-btn', '.active-build', '.rail-build-select',
  '.build-select', '.version-row', '.vaction', '.link-btn', '.auth-provider', '.auth-tab',
  '.modal-close', '.update-dismiss', '.content-item', '.log-list-item', '.theme-card'
].join(',');

const SLAM_TARGETS = [
  ['versionModal', '.modal-card'],
  ['dialog', '.modal-card'],
  ['authOverlay', '.auth-card'],
  ['onboarding', '.onboarding-card'],
  ['commandPalette', '.command-box']
];

export function initFx() {
  document.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    const target = event.target.closest(IMPACT_SELECTOR);
    if (!target) return;
    impact(target, event);
  }, { passive: true });

  // Ground-slam entrance for dialogs and overlays whenever they lose `hidden`.
  for (const [id, selector] of SLAM_TARGETS) {
    const host = document.getElementById(id);
    if (!host) continue;
    let wasHidden = host.classList.contains('hidden');
    const observer = new MutationObserver(() => {
      const hidden = host.classList.contains('hidden');
      if (wasHidden && !hidden && !reduced()) {
        const card = host.querySelector(selector);
        if (card) {
          card.classList.remove('fx-slam');
          void card.offsetWidth;
          card.classList.add('fx-slam');
          setTimeout(() => card.classList.remove('fx-slam'), 380);
        }
      }
      wasHidden = hidden;
    });
    observer.observe(host, { attributes: true, attributeFilter: ['class'] });
  }

  // Command palette rows: blocky flash when navigating by keyboard.
  const list = document.getElementById('commandList');
  if (list) {
    list.addEventListener('pointermove', (event) => {
      const row = event.target.closest('.command-item');
      if (row && !row.classList.contains('fx-step')) {
        row.classList.add('fx-step');
        setTimeout(() => row.classList.remove('fx-step'), 220);
      }
    }, { passive: true });
  }
}

export function pixelBurst(element) {
  if (!element) return;
  const rect = element.getBoundingClientRect();
  spawnSpark(rect.left + rect.width / 2, rect.top + rect.height / 2);
  spawnDust(rect.left + rect.width / 2, rect.top + rect.height / 2, 8);
}

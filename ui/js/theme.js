const THEMES = {
  forest: { name: 'Forest', note: 'тот самый зелёный', accent: '#94ca62', bright: '#b7e783', dark: '#4d7f2c', bg: '#171a16', deep: '#0d100b', surface: '#1b1e18', surface2: '#292f23', line: '#3f4837', sidebar: '#252820' },
  ocean: { name: 'Ocean', note: 'глубина и лёд', accent: '#58c7e8', bright: '#9ce8ff', dark: '#236b82', bg: '#10181b', deep: '#080f12', surface: '#152126', surface2: '#20343b', line: '#34525c', sidebar: '#1b2a30' },
  amethyst: { name: 'Amethyst', note: 'фиолетовый вайб', accent: '#c08cff', bright: '#e0c4ff', dark: '#6d3fa8', bg: '#17131d', deep: '#0d0912', surface: '#1f1929', surface2: '#302540', line: '#4d3c61', sidebar: '#261d33' },
  ember: { name: 'Ember', note: 'тёплый закат', accent: '#ff9a5c', bright: '#ffc79b', dark: '#a84e22', bg: '#1d1511', deep: '#110a07', surface: '#261b15', surface2: '#3b281d', line: '#5c4030', sidebar: '#2f2018' },
  sakura: { name: 'Sakura', note: 'розовый и мягкий', accent: '#f08fb0', bright: '#ffc1d5', dark: '#a84e6b', bg: '#1d1418', deep: '#110a0d', surface: '#271a20', surface2: '#3c2630', line: '#5c3a48', sidebar: '#302028' },
  mono: { name: 'Mono', note: 'чёрно-белый', accent: '#d7d7c8', bright: '#ffffff', dark: '#77776d', bg: '#161616', deep: '#0b0b0b', surface: '#1e1e1e', surface2: '#2d2d2d', line: '#474747', sidebar: '#242424' },
};

function hex(value) {
  const v = String(value || '').replace('#', '');
  return /^[0-9a-f]{6}$/i.test(v) ? v : '94ca62';
}

function mix(value, target, amount) {
  const a = hex(value); const b = hex(target);
  const out = [0, 2, 4].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - amount) + parseInt(b.slice(i, i + 2), 16) * amount));
  return `#${out.map((n) => n.toString(16).padStart(2, '0')).join('')}`;
}

export function applyTheme(settings = {}) {
  const theme = THEMES[settings.theme] || THEMES.forest;
  const accent = settings.accent || theme.accent;
  const root = document.documentElement.style;
  root.setProperty('--bg', theme.bg);
  root.setProperty('--bg-deep', theme.deep);
  root.setProperty('--surface', theme.surface);
  root.setProperty('--surface-2', theme.surface2);
  root.setProperty('--surface-3', mix(theme.surface2, '#ffffff', 0.06));
  root.setProperty('--sidebar', theme.sidebar);
  root.setProperty('--line', theme.line);
  root.setProperty('--line-strong', mix(theme.line, accent, 0.3));
  root.setProperty('--accent', accent);
  root.setProperty('--accent-bright', settings.accent ? mix(accent, '#ffffff', 0.35) : theme.bright);
  root.setProperty('--accent-dark', settings.accent ? mix(accent, '#000000', 0.45) : theme.dark);
  root.setProperty('--accent-ink', mix(accent, '#000000', 0.7));
  root.setProperty('--accent-muted', mix(accent, theme.bg, 0.34));
  root.setProperty('--accent-soft', mix(accent, theme.surface, 0.55));
  document.body.classList.toggle('glass', settings.glass !== false && settings.glassMode !== 'off');
  document.body.dataset.glass = settings.glassMode || (settings.glass === false ? 'off' : 'soft');
  document.body.classList.toggle('glass-ultra', settings.glassMode === 'ultra');
  document.body.classList.toggle('glass-frosted', settings.glassMode === 'frosted');
  document.body.classList.toggle('reduce-motion', Boolean(settings.reduceMotion));
  document.body.classList.toggle('compact', Boolean(settings.compactMode));
  document.body.dataset.theme = settings.theme || 'forest';
  updateWindowIcon(accent);
  updateCursor(accent);
  return { THEMES, theme: settings.theme || 'forest', accent };
}

function updateCursor(accent) {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 32; canvas.height = 32;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, 32, 32);
    ctx.fillStyle = mix(accent, '#10150d', 0.25);
    ctx.strokeStyle = '#11140f';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(3, 2); ctx.lineTo(3, 23); ctx.lineTo(9, 17); ctx.lineTo(14, 27);
    ctx.lineTo(18, 25); ctx.lineTo(13, 15); ctx.lineTo(22, 15); ctx.closePath();
    ctx.fill(); ctx.stroke();
    const data = canvas.toDataURL('image/png');
    document.documentElement.style.setProperty('--cursor-default', `url("${data}") 3 3`);
    document.documentElement.style.setProperty('--cursor-pointer', `url("${data}") 3 3`);
  } catch {}
}

function updateWindowIcon(accent) {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 64; canvas.height = 64;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = accent; ctx.fillRect(0, 0, 64, 64);
    ctx.fillStyle = '#11140f';
    ctx.fillRect(8, 8, 48, 48);
    ctx.fillStyle = mix(accent, '#ffffff', 0.2);
    const px = 8;
    const pattern = ['10000001', '10000001', '01000010', '01000010', '00100100', '00100100', '00011000', '00011000'];
    pattern.forEach((row, y) => [...row].forEach((cell, x) => {
      if (cell === '1') ctx.fillRect(12 + x * 5, 16 + y * 5, 4, 4);
    }));
    window.vibe?.theme?.setIcon?.({ data: canvas.toDataURL('image/png') });
  } catch {}
}

export function applyPanorama(dataUrl) {
  const hero = document.querySelector('.hero-card');
  if (!hero) return;
  if (dataUrl) {
    hero.style.setProperty('--hero-panorama', `url("${dataUrl}")`);
    const layer = document.getElementById('heroPanorama');
    if (layer) layer.style.backgroundImage = `url("${dataUrl}")`;
    hero.classList.add('has-panorama');
  } else {
    hero.classList.remove('has-panorama');
    const layer = document.getElementById('heroPanorama');
    if (layer) layer.style.backgroundImage = '';
  }
}

export { THEMES };

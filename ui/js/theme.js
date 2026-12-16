const THEMES = {
  vibe: { name: 'Vibe', note: 'фиолетовый экспресс', accent: '#a855f7', accent2: '#ec4899', bright: '#d8b4fe', dark: '#6d28d9', bg: '#0b0716', deep: '#07040e', surface: '#120c20', surface2: '#1c1430', line: '#2f2350', sidebar: '#0e0818' },
  amethyst: { name: 'Amethyst', note: 'глубокий аметист', accent: '#8b5cf6', accent2: '#6366f1', bright: '#c4b5fd', dark: '#5b21b6', bg: '#0d0a17', deep: '#070510', surface: '#161026', surface2: '#241a3d', line: '#3b2c5e', sidebar: '#110c1e' },
  ocean: { name: 'Ocean', note: 'глубина и лёд', accent: '#38bdf8', accent2: '#22d3ee', bright: '#a5f3fc', dark: '#0369a1', bg: '#071018', deep: '#040a10', surface: '#0c1a26', surface2: '#152c3d', line: '#254a63', sidebar: '#08131c' },
  ember: { name: 'Ember', note: 'тёплый закат', accent: '#fb923c', accent2: '#f43f5e', bright: '#fed7aa', dark: '#c2410c', bg: '#160d09', deep: '#0d0705', surface: '#221410', surface2: '#38201a', line: '#5a3327', sidebar: '#1a0f0b' },
  sakura: { name: 'Sakura', note: 'розовый и мягкий', accent: '#f472b6', accent2: '#fb7185', bright: '#fbcfe8', dark: '#be185d', bg: '#160b11', deep: '#0d0609', surface: '#241019', surface2: '#3b1c2b', line: '#5e2f44', sidebar: '#1c0d14' },
  mono: { name: 'Mono', note: 'чёрно-белый', accent: '#d7d7c8', accent2: '#a3a3a3', bright: '#ffffff', dark: '#77776d', bg: '#101010', deep: '#080808', surface: '#181818', surface2: '#262626', line: '#414141', sidebar: '#151515' },
};

function hex(value) {
  const v = String(value || '').replace('#', '');
  return /^[0-9a-f]{6}$/i.test(v) ? v : 'a855f7';
}

function mix(value, target, amount) {
  const a = hex(value); const b = hex(target);
  const out = [0, 2, 4].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - amount) + parseInt(b.slice(i, i + 2), 16) * amount));
  return `#${out.map((n) => n.toString(16).padStart(2, '0')).join('')}`;
}

export function applyTheme(settings = {}) {
  const theme = THEMES[settings.theme] || THEMES.vibe;
  const accent = settings.accent || theme.accent;
  const accent2 = settings.accent ? mix(accent, '#ec4899', 0.5) : (theme.accent2 || mix(accent, '#ec4899', 0.5));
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
  root.setProperty('--accent-2', accent2);
  root.setProperty('--accent-bright', settings.accent ? mix(accent, '#ffffff', 0.35) : theme.bright);
  root.setProperty('--accent-dark', settings.accent ? mix(accent, '#000000', 0.45) : theme.dark);
  root.setProperty('--accent-ink', mix(accent, '#000000', 0.7));
  root.setProperty('--accent-muted', mix(accent, theme.bg, 0.34));
  root.setProperty('--accent-soft', mix(accent, theme.surface, 0.55));
  root.setProperty('--glow', `color-mix(in srgb, ${accent} 34%, transparent)`);
  document.body.classList.toggle('glass', settings.glass !== false && settings.glassMode !== 'off');
  document.body.dataset.glass = settings.glassMode || (settings.glass === false ? 'off' : 'soft');
  document.body.classList.toggle('glass-ultra', settings.glassMode === 'ultra');
  document.body.classList.toggle('glass-frosted', settings.glassMode === 'frosted');
  document.body.classList.toggle('reduce-motion', Boolean(settings.reduceMotion));
  document.body.classList.toggle('compact', Boolean(settings.compactMode));
  document.body.dataset.theme = settings.theme || 'vibe';
  updateWindowIcon(accent);
  updateCursor(accent);
  return { THEMES, theme: settings.theme || 'vibe', accent };
}

function updateCursor(accent) {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 32; canvas.height = 32;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, 32, 32);
    ctx.fillStyle = mix(accent, '#f5f3ff', 0.35);
    ctx.strokeStyle = '#0b0716';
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
    const gradient = ctx.createLinearGradient(0, 0, 64, 64);
    gradient.addColorStop(0, accent);
    gradient.addColorStop(1, mix(accent, '#ec4899', 0.65));
    ctx.fillStyle = '#0b0716'; ctx.fillRect(0, 0, 64, 64);
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.roundRect(8, 8, 48, 48, 14);
    ctx.fill();
    ctx.fillStyle = '#0b0716';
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

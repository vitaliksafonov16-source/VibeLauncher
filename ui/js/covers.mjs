// Deterministic pixel-art covers for music tracks. Pure functions: the player
// calls coverForTrack for local files, while tests import this .mjs directly.

const SIZE = 16;

const PALETTES = [
  {
    name: 'sunrise',
    sky: ['#24123f', '#4a2360', '#9c3d6b', '#e8785b'],
    sun: '#ffe66d',
    sunCore: '#fff6b0',
    sunHalo: '#ffb347',
    cloud: '#f6d7e6',
    cloudShade: '#c98bb5',
    hillsFar: '#6a3170',
    hillsMid: '#3c5a78',
    hillsNear: '#2c7a5b',
    ground: '#1b4a3d',
    groundAlt: '#163a30',
    speck: '#f08a4b',
    star: '#ffe9f3',
    dark: true,
  },
  {
    name: 'night',
    sky: ['#070820', '#10143c', '#1a1f5c', '#273078'],
    sun: '#e8f1ff',
    sunCore: '#ffffff',
    sunHalo: '#9ecbff',
    cloud: '#3b4188',
    cloudShade: '#252b62',
    hillsFar: '#1f295c',
    hillsMid: '#151c44',
    hillsNear: '#0d1233',
    ground: '#090d24',
    groundAlt: '#070a1c',
    speck: '#4cc9f0',
    star: '#ffffff',
    dark: true,
  },
  {
    name: 'meadow',
    sky: ['#1b3a78', '#2c62b8', '#4f93dc', '#8cc8ef'],
    sun: '#fff3a6',
    sunCore: '#ffffff',
    sunHalo: '#ffd166',
    cloud: '#ffffff',
    cloudShade: '#c7ddf5',
    hillsFar: '#4d7f8a',
    hillsMid: '#3a8a55',
    hillsNear: '#2a6d42',
    ground: '#1e5434',
    groundAlt: '#18462c',
    speck: '#ffd166',
    star: '#ffffff',
    dark: false,
  },
  {
    name: 'crimson',
    sky: ['#1b0b2b', '#3d1444', '#7c1f5c', '#d94b6a'],
    sun: '#ffd166',
    sunCore: '#fff3b0',
    sunHalo: '#ff7b6b',
    cloud: '#f2a6b8',
    cloudShade: '#a04c79',
    hillsFar: '#5a1d5c',
    hillsMid: '#3a1a4f',
    hillsNear: '#7a2f4f',
    ground: '#2a1235',
    groundAlt: '#210d2b',
    speck: '#ffb347',
    star: '#ffd6e8',
    dark: true,
  },
  {
    name: 'mint',
    sky: ['#072b2b', '#0f4b4b', '#177a73', '#3fc1a5'],
    sun: '#f6ffb0',
    sunCore: '#ffffff',
    sunHalo: '#ffe66d',
    cloud: '#d3fff4',
    cloudShade: '#7dcdb7',
    hillsFar: '#1c5f6b',
    hillsMid: '#1d7a66',
    hillsNear: '#2f9e72',
    ground: '#15493f',
    groundAlt: '#103a33',
    speck: '#f6ffb0',
    star: '#e8fff8',
    dark: false,
  },
  {
    name: 'violet',
    sky: ['#120820', '#28134a', '#4b2280', '#8b4dcc'],
    sun: '#ffd6fa',
    sunCore: '#ffffff',
    sunHalo: '#e879f9',
    cloud: '#e2c7ff',
    cloudShade: '#9b6dd6',
    hillsFar: '#4a2a7a',
    hillsMid: '#34205e',
    hillsNear: '#5b2c8a',
    ground: '#23143d',
    groundAlt: '#1b0f30',
    speck: '#f0abfc',
    star: '#ffffff',
    dark: true,
  },
];

function hashString(value) {
  let hash = 2166136261;
  const text = String(value || '');
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return hash >>> 0;
}

function seededRandom(seed) {
  let state = seed >>> 0 || 1;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function emptyGrid() {
  return Array.from({ length: SIZE }, () => Array(SIZE).fill(null));
}

function drawScene(palette, seed, options = {}) {
  const rng = seededRandom(seed);
  const grid = emptyGrid();
  const set = (x, y, color) => {
    if (x < 0 || y < 0 || x >= SIZE || y >= SIZE || !color) return;
    grid[y][x] = color;
  };

  // Sky bands from top to horizon.
  const skyRows = [3, 3, 2, 2];
  let row = 0;
  for (let band = 0; band < skyRows.length; band++) {
    for (let r = 0; r < skyRows[band] && row < SIZE; r++, row++) {
      for (let x = 0; x < SIZE; x++) set(x, row, palette.sky[band]);
    }
  }

  if (options.stars || palette.dark) {
    const count = options.stars || 16;
    for (let i = 0; i < count; i++) {
      const x = Math.floor(rng() * SIZE);
      const y = Math.floor(rng() * 8);
      set(x, y, i % 5 === 0 ? palette.sunHalo : palette.star);
    }
  }

  // Blocky sun or moon with a bright core.
  const sunX = options.sunX ?? (rng() < 0.5 ? 2 : 9);
  const sunY = options.sunY ?? 2;
  for (let dy = 0; dy < 4; dy++) {
    for (let dx = 0; dx < 4; dx++) {
      if ((dx === 0 || dx === 3) && (dy === 0 || dy === 3)) continue;
      set(sunX + dx, sunY + dy, palette.sun);
    }
  }
  set(sunX + 1, sunY + 1, palette.sunCore);
  set(sunX + 2, sunY + 1, palette.sunCore);
  set(sunX + 1, sunY + 2, palette.sunCore);
  if (options.halo) {
    set(sunX - 1, sunY + 1, palette.sunHalo);
    set(sunX + 4, sunY + 1, palette.sunHalo);
    set(sunX + 1, sunY - 1, palette.sunHalo);
  }

  // Two pixel clouds made of stepped runs.
  if (options.clouds !== false) {
    const clouds = [
      { x: 1 + Math.floor(rng() * 4), y: 4 + Math.floor(rng() * 2) },
      { x: 8 + Math.floor(rng() * 4), y: 5 + Math.floor(rng() * 2) },
    ];
    for (const cloud of clouds) {
      const w = 4 + Math.floor(rng() * 2);
      for (let dx = 0; dx < w; dx++) set(cloud.x + dx, cloud.y, palette.cloud);
      for (let dx = 1; dx < w - 1; dx++) set(cloud.x + dx, cloud.y + 1, palette.cloudShade);
    }
  }

  // Layered hills built from sine waves plus per-seed jitter.
  const layers = [
    { base: 9, amp: 1.6, color: palette.hillsFar, period: 5 + rng() * 2 },
    { base: 11, amp: 1.3, color: palette.hillsMid, period: 4 + rng() * 2 },
    { base: 12.5, amp: 1.0, color: palette.hillsNear, period: 3 + rng() * 2 },
  ];
  for (const layer of layers) {
    const phase = rng() * Math.PI * 2;
    for (let x = 0; x < SIZE; x++) {
      const top = Math.round(layer.base + Math.sin(x / layer.period + phase) * layer.amp);
      for (let y = top; y < SIZE; y++) set(x, y, layer.color);
    }
  }

  // Ground with a pixel speckle texture.
  const groundTop = 13 + (rng() < 0.4 ? 0 : 1);
  for (let y = groundTop; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) set(x, y, y === groundTop ? palette.hillsNear : palette.ground);
  }
  for (let i = 0; i < 14; i++) {
    const x = Math.floor(rng() * SIZE);
    const y = groundTop + 1 + Math.floor(rng() * (SIZE - groundTop - 1));
    set(x, y, i % 3 === 0 ? palette.speck : palette.groundAlt);
  }

  // A small pixel tree on one side grounds the scene as Minecraft-adjacent.
  if (options.tree !== false) {
    const treeX = options.treeX ?? (rng() < 0.5 ? 3 : 11);
    const trunkTop = groundTop - 3;
    set(treeX, trunkTop, '#6b4226');
    set(treeX, trunkTop + 1, '#6b4226');
    set(treeX - 1, trunkTop, palette.hillsNear);
    set(treeX + 1, trunkTop, palette.hillsNear);
    set(treeX, trunkTop - 1, palette.hillsFar);
    set(treeX - 1, trunkTop - 1, palette.hillsNear);
    set(treeX + 1, trunkTop - 1, palette.hillsNear);
  }

  // A tiny 3x3 glowing heart scattered as a hidden detail.
  if (options.heart) {
    const hx = 6;
    const hy = 6;
    const color = palette.speck;
    set(hx, hy, color); set(hx + 2, hy, color);
    set(hx, hy + 1, color); set(hx + 1, hy + 1, palette.sunCore); set(hx + 2, hy + 1, color);
    set(hx + 1, hy + 2, color);
  }

  return grid;
}

function drawPulse(seed) {
  const rng = seededRandom(seed);
  const grid = emptyGrid();
  const colors = ['#ff4fa3', '#4cc9f0', '#c084fc', '#ffe66d', '#ff8fab', '#34d399'];
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      grid[y][x] = y % 2 === 0 ? '#120a24' : '#170d2e';
    }
  }
  for (let x = 0; x < SIZE; x += 4) {
    for (let y = 0; y < SIZE; y++) grid[y][x] = '#24143f';
  }
  for (let y = 0; y < SIZE; y += 4) {
    for (let x = 0; x < SIZE; x++) grid[y][x] = '#24143f';
  }
  const heights = [5, 9, 4, 11, 7, 12, 6, 10, 4];
  for (let i = 0; i < heights.length; i++) {
    const x = 1 + i * 1.6;
    const xi = Math.floor(x);
    const height = Math.max(3, Math.round(heights[i] * (0.75 + rng() * 0.35)));
    const color = colors[i % colors.length];
    for (let y = 13 - height; y <= 13; y++) {
      grid[y][xi] = y === 13 - height ? '#ffffff' : color;
      if (xi + 1 < SIZE - 1) grid[y][xi + 1] = color;
    }
  }
  for (let x = 0; x < SIZE; x++) {
    grid[14][x] = '#0c0618';
    grid[15][x] = '#090412';
  }
  return grid;
}

function gridToSvg(grid, pixelSize = 4) {
  const parts = [];
  const width = SIZE * pixelSize;
  for (let y = 0; y < SIZE; y++) {
    let x = 0;
    while (x < SIZE) {
      const color = grid[y][x];
      if (!color) { x++; continue; }
      let run = 1;
      while (x + run < SIZE && grid[y][x + run] === color) run++;
      parts.push(`<rect x="${x * pixelSize}" y="${y * pixelSize}" width="${run * pixelSize}" height="${pixelSize}" fill="${color}"/>`);
      x += run;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${width}" shape-rendering="crispEdges">${parts.join('')}</svg>`;
}

function toDataUrl(svg) {
  // All cover strings are ASCII; btoa is available in Electron renderer and
  // Node 16+, so the same helper works in tests.
  return `data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}`;
}

function encodeSvg(svg) {
  if (typeof btoa === 'function') return `data:image/svg+xml;base64,${btoa(svg)}`;
  return toDataUrl(svg);
}

export const BUILTIN_COVER_KEYS = {
  '01-menu-of-tomorrow.mp3': 'menu',
  '02-nostalgic-digital-exploration.mp3': 'nostalgic',
  '03-interface-pulse.mp3': 'pulse',
};

function builtinKind(track) {
  const id = String(track?.id || '').toLowerCase();
  if (BUILTIN_COVER_KEYS[id]) return BUILTIN_COVER_KEYS[id];
  if (/^01[-_ ]/.test(id) || /menu of tomorrow/i.test(track?.title || '')) return 'menu';
  if (/^02[-_ ]/.test(id) || /nostalgic digital/i.test(track?.title || '')) return 'nostalgic';
  if (/^03[-_ ]/.test(id) || /interface pulse/i.test(track?.title || '')) return 'pulse';
  return null;
}

export function coverGridForTrack(track) {
  const title = String(track?.title || track?.id || 'VibeLauncher');
  const artist = String(track?.artist || '');
  const kind = builtinKind(track);
  if (kind === 'menu') {
    return { kind: 'builtin', name: 'Menu of Tomorrow', grid: drawScene(PALETTES[0], 0x51a7, { sunX: 6, sunY: 2, halo: true, tree: false, stars: 7 }) };
  }
  if (kind === 'nostalgic') {
    return { kind: 'builtin', name: 'Nostalgic Digital Exploration', grid: drawScene(PALETTES[1], 0x9e21, { sunX: 10, sunY: 1, halo: true, stars: 34, treeX: 13 }) };
  }
  if (kind === 'pulse') {
    return { kind: 'builtin', name: 'Interface Pulse', grid: drawPulse(0x1f3a) };
  }
  const seed = hashString(`${title}|${artist}`);
  const palette = PALETTES[seed % PALETTES.length];
  const grid = drawScene(palette, seed, {
    halo: seed % 3 === 0,
    heart: seed % 5 === 0,
    tree: seed % 2 === 0,
  });
  return { kind: 'generated', name: palette.name, grid };
}

export function coverForTrack(track) {
  const { kind, grid, name } = coverGridForTrack(track);
  const svg = gridToSvg(grid);
  return {
    kind,
    name,
    svg,
    dataUrl: encodeSvg(svg),
  };
}

export function coverForSmtc(info) {
  const thumb = typeof info?.thumbnail === 'string' ? info.thumbnail : '';
  if (thumb.startsWith('data:image/')) {
    return {
      kind: 'artwork',
      name: info?.appLabel || 'Yandex Music',
      dataUrl: thumb,
      svg: '',
    };
  }
  const track = {
    id: `yandex:${info?.source || info?.sourceKind || 'session'}`,
    title: info?.title || info?.appLabel || 'Yandex Music',
    artist: info?.artist || '',
  };
  return { ...coverForTrack(track), kind: 'generated' };
}

export const __test = { hashString, seededRandom, drawScene, gridToSvg, PALETTES, SIZE };

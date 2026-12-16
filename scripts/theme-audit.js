'use strict';
const fs = require('node:fs');
const file = 'ui/styles.css';
const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
const map = [
  ['#94ca62', 'var(--accent)'],
  ['#b7e783', 'var(--accent-bright)'],
  ['#4d7f2c', 'var(--accent-dark)'],
  ['#83b94d', 'var(--accent-muted)'],
  ['#92ca59', 'var(--accent)'],
  ['#a2d76b', 'var(--accent-bright)'],
  ['#3b4a2e', 'color-mix(in srgb, var(--accent-muted) 45%, var(--surface-2))'],
  ['#2d3229', 'var(--surface-2)'],
  ['#354329', 'color-mix(in srgb, var(--accent-muted) 45%, var(--surface-2))'],
  ['#91c65b', 'var(--accent)'],
  ['#daecc3', 'var(--text)'],
  ['#e9f7d8', 'var(--text)'],
  ['#5c9437', 'var(--accent-dark)'],
  ['#96c85e', 'var(--accent-bright)'],
  ['#24440f', 'var(--accent-dark)'],
  ['#e8fadd', 'var(--text)'],
  ['#c9ed87', 'var(--accent-bright)'],
  ['#dff6c4', 'var(--text)'],
  ['#dbe8cf', 'var(--text-soft)'],
  ['#edf5e4', 'var(--text)'],
  ['#e3edd8', 'var(--text)'],
  ['#d1dec1', 'var(--text-soft)'],
  ['#77915f', 'var(--line-strong)'],
  ['#6f914f', 'var(--accent-muted)'],
  ['#c0ee91', 'var(--accent-bright)'],
  ['#77b846', 'var(--accent)'],
  ['#e0ffc0', 'var(--accent-bright)'],
  ['#20271c', 'var(--surface)'],
  ['#1f261b', 'var(--surface)'],
  ['#252d20', 'var(--surface-2)'],
  ['#3d4834', 'var(--line)'],
  ['#606a52', 'var(--line-strong)'],
  ['#20251b', 'var(--bg-deep)'],
  ['#10150d', 'var(--accent-ink)'],
  ['#9fba81', 'var(--muted)'],
  ['#8b9381', 'var(--muted)'],
  ['#9fb38c', 'var(--muted)'],
];
for (let i = 0; i < lines.length; i += 1) {
  if (/^\s*--accent/.test(lines[i])) continue;
  for (const [from, to] of map) lines[i] = lines[i].replace(new RegExp(from, 'gi'), to);
  lines[i] = lines[i]
    .replace(/rgba\(148,\s*202,\s*98/g, 'color-mix(in srgb, var(--accent)')
    .replace(/rgba\(119,\s*184,\s*70/g, 'color-mix(in srgb, var(--accent)');
}
fs.writeFileSync(file, lines.join('\n'), 'utf8');
console.log('patched', file);

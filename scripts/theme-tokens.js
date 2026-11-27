'use strict';
const fs = require('node:fs');
const file = 'ui/styles.css';
const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);

function rgb(hex) {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
}
function luminosity(r, g, b) {
  const f = (c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
function greenish(hex) {
  const [r, g, b] = rgb(hex);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const sat = max === 0 ? 0 : (max - min) / max;
  const hue = (() => {
    if (max === min) return 0;
    let h;
    if (max === r) h = ((g - b) / (max - min)) % 6;
    else if (max === g) h = (b - r) / (max - min) + 2;
    else h = (r - g) / (max - min) + 4;
    return (h * 60 + 360) % 360;
  })();
  return sat > 0.06 && hue > 65 && hue < 165;
}

for (let i = 0; i < lines.length; i += 1) {
  if (/^\s*--accent/.test(lines[i])) continue;
  lines[i] = lines[i].replace(/#[0-9a-f]{6}/gi, (hex) => {
    if (!greenish(hex)) return hex;
    const [r, g, b] = rgb(hex);
    const l = luminosity(r, g, b);
    if (l > 0.62) return 'var(--text-soft)';
    if (l > 0.32) return 'var(--muted)';
    if (l > 0.12) return 'var(--surface-2)';
    return 'var(--bg-deep)';
  });
}
fs.writeFileSync(file, lines.join('\n'), 'utf8');
console.log('theme tokens applied');

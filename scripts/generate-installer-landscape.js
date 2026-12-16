'use strict';

// Generates the installer backdrop in the 5.0 "Express" palette: a dark
// violet night valley with the same glowing orb motif as the launcher hero.
// Pure Node (zlib + manual PNG chunks) so the asset can be rebuilt anywhere.

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const width = 1280;
const height = 728;
const pixels = Buffer.alloc(width * height * 3);

function clamp(value) { return Math.max(0, Math.min(255, Math.round(value))); }
function setPixel(x, y, color) {
  if (x < 0 || y < 0 || x >= width || y >= height) return;
  const index = (y * width + x) * 3;
  pixels[index] = clamp(color[0]);
  pixels[index + 1] = clamp(color[1]);
  pixels[index + 2] = clamp(color[2]);
}
function blendPixel(x, y, color, alpha) {
  if (alpha <= 0) return;
  if (x < 0 || y < 0 || x >= width || y >= height) return;
  const index = (y * width + x) * 3;
  pixels[index] += (color[0] - pixels[index]) * alpha;
  pixels[index + 1] += (color[1] - pixels[index + 1]) * alpha;
  pixels[index + 2] += (color[2] - pixels[index + 2]) * alpha;
}

// Sky gradient.
const skyTop = [10, 6, 22];
const skyBottom = [46, 28, 70];
for (let y = 0; y < height; y++) {
  const t = Math.pow(y / height, 0.78);
  const color = [
    skyTop[0] + (skyBottom[0] - skyTop[0]) * t,
    skyTop[1] + (skyBottom[1] - skyTop[1]) * t,
    skyTop[2] + (skyBottom[2] - skyTop[2]) * t,
  ];
  for (let x = 0; x < width; x++) setPixel(x, y, color);
}

// Stars.
let seed = 1337;
const random = () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};
for (let i = 0; i < 220; i++) {
  const x = Math.floor(random() * width);
  const y = Math.floor(Math.pow(random(), 1.5) * 430);
  const brightness = 0.25 + random() * 0.65;
  blendPixel(x, y, [216, 196, 255], brightness);
  if (random() > 0.82) {
    blendPixel(x + 1, y, [216, 196, 255], brightness * 0.4);
    blendPixel(x, y + 1, [216, 196, 255], brightness * 0.4);
  }
}

// Orb glow.
const orbX = 908;
const orbY = 306;
for (let y = Math.floor(orbY - 300); y < orbY + 300; y++) {
  for (let x = Math.floor(orbX - 300); x < orbX + 300; x++) {
    const dx = (x - orbX) / 230;
    const dy = (y - orbY) / 230;
    const distance = Math.sqrt(dx * dx + dy * dy);
    if (distance >= 1) continue;
    const falloff = Math.pow(1 - distance, 2.4);
    blendPixel(x, y, [143, 82, 222], falloff * 0.5);
  }
}

function mountain(baseY, amplitude, frequency, phase, color) {
  for (let x = 0; x < width; x++) {
    const ridge = baseY
      + Math.sin(x / frequency + phase) * amplitude
      + Math.sin(x / (frequency * 0.37) + phase * 1.7) * amplitude * 0.35;
    const top = Math.round(ridge);
    for (let y = Math.max(0, top); y < height; y++) blendPixel(x, y, color, 1);
  }
}

mountain(438, 52, 320, 0.7, [42, 26, 68]);
mountain(492, 46, 240, 2.1, [33, 20, 55]);
mountain(548, 38, 180, 4.3, [24, 14, 42]);
// Valley floor.
for (let y = 566; y < height; y++) {
  const t = (y - 566) / (height - 566);
  const color = [21, 12, 36];
  for (let x = 0; x < width; x++) {
    const glow = Math.pow(1 - Math.abs(x - orbX) / width, 6) * (1 - t) * 0.55;
    blendPixel(x, y, color, 1);
    if (glow > 0) blendPixel(x, y, [168, 120, 240], glow * 0.25);
  }
}

// The orb itself with a soft rim.
for (let y = Math.floor(orbY - 130); y < orbY + 130; y++) {
  for (let x = Math.floor(orbX - 130); x < orbX + 130; x++) {
    const dx = (x - orbX) / 124;
    const dy = (y - orbY) / 124;
    const distance = Math.sqrt(dx * dx + dy * dy);
    if (distance > 1) continue;
    const light = Math.max(0, 1 - Math.hypot(dx + 0.32, dy + 0.38) * 0.9);
    const color = [
      118 + light * 130,
      70 + light * 110,
      196 + light * 55,
    ];
    const edge = distance > 0.95 ? 0.7 : 1;
    blendPixel(x, y, color, edge);
  }
}

// A few floating glass shards, echoing the launcher hero.
function polygon(points, color, alpha = 1) {
  const minY = Math.max(0, Math.floor(Math.min(...points.map((p) => p[1]))));
  const maxY = Math.min(height - 1, Math.ceil(Math.max(...points.map((p) => p[1]))));
  for (let y = minY; y <= maxY; y++) {
    const intersections = [];
    for (let i = 0; i < points.length; i++) {
      const a = points[i];
      const b = points[(i + 1) % points.length];
      if ((a[1] <= y && b[1] > y) || (b[1] <= y && a[1] > y)) {
        intersections.push(a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
      }
    }
    intersections.sort((l, r) => l - r);
    for (let i = 0; i + 1 < intersections.length; i += 2) {
      for (let x = Math.ceil(intersections[i]); x <= Math.floor(intersections[i + 1]); x++) {
        blendPixel(x, y, color, alpha);
      }
    }
  }
}
polygon([[1050, 190], [1140, 210], [1112, 300], [1026, 286]], [188, 150, 246], 0.2);
polygon([[770, 350], [852, 366], [846, 448], [766, 432]], [168, 122, 236], 0.16);
polygon([[998, 380], [1056, 394], [1038, 452], [982, 440]], [208, 168, 255], 0.12);

// PNG chunks.
const table = (() => {
  const values = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    values[n] = c >>> 0;
  }
  return values;
})();
function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = table[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([length, body, crc]);
}

const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(width, 0);
ihdr.writeUInt32BE(height, 4);
ihdr[8] = 8;
ihdr[9] = 2;
ihdr[10] = 0;
ihdr[11] = 0;
ihdr[12] = 0;

const raw = Buffer.alloc((width * 3 + 1) * height);
for (let y = 0; y < height; y++) {
  raw[y * (width * 3 + 1)] = 0;
  pixels.copy(raw, y * (width * 3 + 1) + 1, y * width * 3, (y + 1) * width * 3);
}

const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', ihdr),
  chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0)),
]);

const output = path.join(__dirname, '..', 'installer', 'assets', 'landscape.png');
fs.writeFileSync(output, png);
console.log(`[installer-art] ${output} (${(png.length / 1024).toFixed(0)} KB)`);

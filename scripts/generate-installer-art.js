'use strict';

const fs = require('node:fs');
const path = require('node:path');

const width = 164;
const height = 314;
const pixels = Buffer.alloc(width * height * 3);

const palette = {
  bg1: [11, 20, 14],
  bg2: [19, 30, 20],
  bg3: [30, 41, 28],
  grass: [82, 119, 63],
  grassDark: [43, 69, 42],
  green: [143, 205, 87],
  greenBright: [187, 242, 142],
  greenSoft: [157, 183, 142],
  neon: [201, 237, 135],
  text: [242, 244, 231],
  textSoft: [186, 196, 171],
  stroke: [101, 124, 87],
  shadow: [15, 18, 12],
};

function setPixel(x, y, color) {
  if (x < 0 || y < 0 || x >= width || y >= height) return;
  const index = (y * width + x) * 3;
  pixels[index] = color[2];
  pixels[index + 1] = color[1];
  pixels[index + 2] = color[0];
}

function rect(x, y, w, h, color) {
  for (let py = Math.max(0, y); py < Math.min(height, y + h); py++) {
    for (let px = Math.max(0, x); px < Math.min(width, x + w); px++) setPixel(px, py, color);
  }
}

function circle(x0, y0, radius, color) {
  for (let y = Math.max(0, y0 - radius); y <= Math.min(height - 1, y0 + radius); y++) {
    for (let x = Math.max(0, x0 - radius); x <= Math.min(width - 1, x0 + radius); x++) {
      const dx = x - x0;
      const dy = y - y0;
      if (dx * dx + dy * dy <= radius * radius) setPixel(x, y, color);
    }
  }
}

function polygon(points, color) {
  const minY = Math.max(0, Math.min(...points.map((point) => point[1])));
  const maxY = Math.min(height - 1, Math.max(...points.map((point) => point[1])));
  for (let y = minY; y <= maxY; y++) {
    const intersections = [];
    for (let i = 0; i < points.length; i++) {
      const [x1, y1] = points[i];
      const [x2, y2] = points[(i + 1) % points.length];
      if ((y1 <= y && y2 > y) || (y2 <= y && y1 > y)) {
        intersections.push(x1 + ((y - y1) * (x2 - x1)) / (y2 - y1));
      }
    }
    intersections.sort((a, b) => a - b);
    for (let i = 0; i + 1 < intersections.length; i += 2) {
      const start = Math.ceil(intersections[i]);
      const end = Math.floor(intersections[i + 1]);
      if (end >= start) rect(start, y, end - start + 1, 1, color);
    }
  }
}

const glyphs = {
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  G: ['01111', '10000', '10000', '10111', '10001', '10001', '01111'],
  I: ['11111', '00100', '00100', '00100', '00100', '00100', '11111'],
  J: ['00001', '00001', '00001', '00001', '10001', '10001', '01110'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10001', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  V: ['10001', '10001', '10001', '01010', '01010', '00100', '00100'],
  X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
  '0': ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00010', '00100', '01000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '10000', '11110', '00001', '00001', '11110'],
  '6': ['01110', '10000', '10000', '11110', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00001', '01110'],
};

function pixelText(value, x, y, scale, color) {
  let cursor = x;
  for (const char of value) {
    const upper = char.toUpperCase();
    if (char === ' ') { cursor += scale * 4; continue; }
    if (char === '.') { rect(cursor + scale, y + scale * 5, scale, scale, color); cursor += scale * 3; continue; }
    const matrix = glyphs[upper];
    if (!matrix) { cursor += scale * 5; continue; }
    for (let row = 0; row < 7; row++) {
      for (let col = 0; col < 5; col++) {
        if (matrix[row][col] === '1') rect(cursor + col * scale, y + row * scale, scale, scale, color);
      }
    }
    cursor += scale * 6;
  }
}

function line(x, y, w, h, color) {
  rect(x, y, w, h, color);
}

for (let y = 0; y < height; y++) {
  const mix = y / height;
  const color = [Math.round(22 + mix * 12), Math.round(31 + mix * 17), Math.round(20 + mix * 15)];
  rect(0, y, width, 1, color);
}

rect(0, 0, width, 40, [17, 22, 15]);
rect(0, 39, width, 2, [131, 203, 93]);

const glow = [130, 205, 90];
for (let i = 0; i < 10; i++) {
  rect(0, 40 + i, width, 1, [i === 0 ? 34 : 21, i === 0 ? 32 : 18, i === 0 ? 27 : 15]);
}

rect(22, 70, 120, 112, [14, 24, 16]);
rect(28, 76, 108, 100, [22, 38, 28]);
rect(35, 83, 94, 86, [63, 99, 52]);
rect(48, 96, 68, 68, [141, 216, 122]);
polygon([[57, 95], [80, 95], [90, 119], [101, 95], [125, 95], [90, 136], [78, 136]], [17, 38, 29]);
rect(59, 143, 62, 10, [17, 38, 29]);

const horizon = [
  [0, 280], [26, 246], [56, 280], [82, 233], [98, 280], [132, 225], [164, 285], [164, 314], [0, 314],
];
polygon(horizon, [44, 71, 43]);
polygon([[0, 300], [20, 278], [35, 290], [70, 272], [92, 299], [126, 264], [164, 302], [164, 314], [0, 314]], [61, 97, 59]);

pixelText('VIBE', 47, 190, 2, palette.text);
pixelText('EXPRESS 5.0.0', 44, 216, 1, palette.neon);
line(18, 240, 128, 1, [82, 101, 72]);
pixelText('JAVA', 34, 255, 1, palette.textSoft);
pixelText('EDITION', 85, 255, 1, palette.textSoft);

for (let i = 0; i < 8; i++) {
  const x = 22 + i * 16;
  const y = 276;
  if (i < 6) {
    rect(x, y, 10, 10, [106, 145, 78]);
    rect(x + 3, y + 3, 4, 4, [163, 211, 134]);
  } else {
    rect(x, y, 10, 10, [52, 60, 52]);
  }
}

rect(0, 288, width, 26, [18, 26, 19]);
rect(0, 312, width, 2, [19, 35, 24]);

// Re-map the legacy green pixel scene into the 5.0 violet palette. Every pixel
// is mapped by luminance onto the Express purple ramp, so the artwork keeps its
// pixel structure while the whole install matches the new launcher theme.
for (let i = 0; i < pixels.length; i += 3) {
  const blue = pixels[i];
  const green = pixels[i + 1];
  const red = pixels[i + 2];
  const t = Math.pow((0.2126 * red + 0.7152 * green + 0.0722 * blue) / 255, 1.15);
  pixels[i] = Math.round(22 + t * (254 - 22));
  pixels[i + 1] = Math.round(7 + t * (180 - 7));
  pixels[i + 2] = Math.round(11 + t * (216 - 11));
}

const rowBytes = Math.ceil((width * 3) / 4) * 4;
const pixelData = Buffer.alloc(rowBytes * height);
for (let y = 0; y < height; y++) {
  const source = y * width * 3;
  const target = (height - 1 - y) * rowBytes;
  pixels.copy(pixelData, target, source, source + width * 3);
}

const header = Buffer.alloc(54);
header.write('BM', 0);
header.writeUInt32LE(header.length + pixelData.length, 2);
header.writeUInt32LE(54, 10);
header.writeUInt32LE(40, 14);
header.writeInt32LE(width, 18);
header.writeInt32LE(height, 22);
header.writeUInt16LE(1, 26);
header.writeUInt16LE(24, 28);
header.writeUInt32LE(pixelData.length, 34);
header.writeInt32LE(2835, 38);
header.writeInt32LE(2835, 42);

const output = path.join(__dirname, '..', 'build', 'installer-sidebar.bmp');
fs.writeFileSync(output, Buffer.concat([header, pixelData]));
console.log(`Created ${output} (${width}x${height})`);


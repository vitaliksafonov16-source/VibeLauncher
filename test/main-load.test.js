'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

test('Windows UI URL uses forward slashes and percent-encoded Cyrillic', () => {
  const file = path.join('C:\\Users\\Example\\Документы\\VibeLauncher', 'ui', 'index.html');
  const href = pathToFileURL(file).href;
  assert.ok(href.startsWith('file:///'));
  assert.ok(!href.includes('\\'));
  assert.ok(href.includes('%D0%94'));
});

test('main.js loads the renderer through pathToFileURL, not loadFile', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
  assert.match(source, /pathToFileURL/);
  assert.match(source, /mainWindow\.loadURL\(indexUrl\)/);
  const primary = source.indexOf('mainWindow.loadURL(indexUrl)');
  const fallback = source.indexOf('mainWindow.loadFile(indexHtml)');
  assert.ok(primary >= 0, 'primary loadURL must exist');
  if (fallback >= 0) assert.ok(primary < fallback, 'loadFile may only be a fallback');
});

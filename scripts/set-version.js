'use strict';

const fs = require('node:fs');

const version = String(process.argv[2] || '').replace(/^v/i, '');
const dry = process.argv.includes('--dry-run');
if (!/^\d+\.\d+\.\d+$/.test(version)) {
  console.error('Использование: node scripts/set-version.js 5.0.1 [--dry-run]');
  process.exit(1);
}

const changes = [];
function patch(file, pattern, replacement) {
  const before = fs.readFileSync(file, 'utf8');
  const after = before.replace(pattern, replacement);
  if (after !== before) {
    changes.push(file);
    if (!dry) fs.writeFileSync(file, after, 'utf8');
  }
}

patch('package.json', /"version": "\d+\.\d+\.\d+"/, `"version": "${version}"`);
patch('package-lock.json', /^  "version": "\d+\.\d+\.\d+"/m, `  "version": "${version}"`);
patch('package-lock.json', /("packages": \{\s*"": \{\s*"name": "[^"]+",\s*"version": )"\d+\.\d+\.\d+"/, `$1"${version}"`);
patch('package.json', /("description": "VibeLauncher )\d+\.\d+\.\d+([^"]*)"/, `$1${version}$2"`);
patch('src/shared/constants.js', /const APP_VERSION = '\d+\.\d+\.\d+';/, `const APP_VERSION = '${version}';`);
patch('src/shared/constants.js', /const APP_BUILD = '\d+\.\d+\.\d+';/, `const APP_BUILD = '${version}';`);
patch('installer/Setup.cs', /Title = "VibeLauncher Setup[^"]*";/, `Title = "VibeLauncher Setup — ${version} Express";`);
patch('installer/Setup.cs', /\d+\.\d+\.\d+/g, version);
patch('installer/build-setup.ps1', /VibeLauncher-[\d.]+-Setup\.exe/g, `VibeLauncher-${version}-Setup.exe`);
patch('ui/index.html', /\d+\.\d+\.\d+/g, version);
patch('README.md', /version-\d+\.\d+\.\d+-/, `version-${version}-`);
patch('README.md', /npm run version:set -- \d+\.\d+\.\d+/, `npm run version:set -- ${version}`);
patch('README.md', /VibeLauncher \d+\.\d+\.\d+ «Express»/, `VibeLauncher ${version} «Express»`);
patch('README.md', /Техническая версия: `\d+\.\d+\.\d+`/, `Техническая версия: \`${version}\``);

console.log(`${dry ? 'Будет обновлено' : 'Обновлено'}: ${changes.length ? [...new Set(changes)].join(', ') : 'ничего'}`);
console.log(`Версия: ${version}`);
console.log('Дальше: npm test && npm run build && npm run build:setup');

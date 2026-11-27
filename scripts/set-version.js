'use strict';

const fs = require('node:fs');

const version = String(process.argv[2] || '').replace(/^v/i, '');
const dry = process.argv.includes('--dry-run');
if (!/^\d+\.\d+\.\d+$/.test(version)) {
  console.error('Использование: node scripts/set-version.js 3.0.1 [--dry-run]');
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
patch('package-lock.json', /"version": "\d+\.\d+\.\d+"/g, `"version": "${version}"`);
patch('package-lock.json', /"version": "\d+\.\d+\.\d+"/, `"version": "${version}"`);
patch('package.json', /"description": "VibeLauncher Beta-Test \d+\.\d+\.\d+[^"]*"/, `"description": "VibeLauncher Beta-Test ${version} - Minecraft launcher with themes, onboarding and cloud accounts"`);
patch('src/shared/constants.js', /const APP_VERSION = '\d+\.\d+\.\d+';/, `const APP_VERSION = '${version}';`);
patch('src/shared/constants.js', /const APP_BUILD = '\d+\.\d+\.\d+';/, `const APP_BUILD = '${version}';`);
patch('installer/Setup.cs', /Title = "VibeLauncher Setup — Beta-Test \d+\.\d+\.\d+";/, `Title = "VibeLauncher Setup — Beta-Test ${version}";`);
patch('installer/Setup.cs', /beta-test\s+\(\d+\.\d+\.\d+\)/g, `beta-test (${version})`);
patch('installer/Setup.cs', /VibeLauncher Beta-Test \d+\.\d+\.\d+/g, `VibeLauncher Beta-Test ${version}`);
patch('installer/build-setup.ps1', /VibeLauncher-Beta-Test-\d+\.\d+\.\d+-Setup\.exe/g, `VibeLauncher-Beta-Test-${version}-Setup.exe`);
patch('ui/index.html', /\b3\.0\.0\b/g, version);
patch('README.md', /\b3\.0\.0\b/g, version);

console.log(`${dry ? 'Будет обновлено' : 'Обновлено'}: ${changes.length ? changes.join(', ') : 'ничего'}`);
console.log(`Версия: ${version}`);
console.log('Дальше: npm test && npm run build && npm run build:setup');

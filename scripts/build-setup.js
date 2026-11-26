'use strict';

const { spawnSync } = require('node:child_process');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const script = path.join(root, 'installer', 'build-setup.ps1');
const result = spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script], {
  cwd: root,
  stdio: 'inherit',
});
process.exit(result.status == null ? 1 : result.status);

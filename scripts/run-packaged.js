const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');

const root = path.join(__dirname, '..');
const exe = path.join(root, 'dist', 'VibeLauncher', 'VibeLauncher.exe');
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
delete env.ELECTRON_NO_ATTACH_CONSOLE;
env.VIBE_E2E_SCRIPT = path.join(root, 'scripts', 'e2e-catalog.js');
env.VIBE_SCREENSHOT = 'packaged-catalog.png';
const args = ['--no-sandbox', '--disable-gpu'];
console.error(`[run-packaged] ${exe}`);
const child = spawn(exe, args, { cwd: root, env, stdio: 'inherit' });
child.on('exit', (code, signal) => {
  console.error(`[run-packaged] exit=${code} signal=${signal}`);
  process.exit(code ?? 1);
});

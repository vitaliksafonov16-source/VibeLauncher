const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const electron = path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe');
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
delete env.ELECTRON_NO_ATTACH_CONSOLE;

const runtime = path.join(root, '.runtime');
env.VIBE_DATA_DIR = process.env.VIBE_DATA_DIR || runtime;
env.VIBE_USER_DATA = process.env.VIBE_USER_DATA || path.join(env.VIBE_DATA_DIR, '.electron');
fs.mkdirSync(env.VIBE_USER_DATA, { recursive: true });

let args = process.argv.slice(2);
if (!args.includes('--no-sandbox')) args.unshift('--no-sandbox');
// Screenshot automation runs on a software rasterizer for deterministic PNGs.
// Normal dev launches keep GPU compositing so the glass UI matches production.
const smokeRun = args.includes('--smoke') || process.env.VIBE_SMOKE === '1';
if (smokeRun && !args.includes('--disable-gpu')) args.unshift('--disable-gpu');
if (args.includes('--smoke')) {
  env.VIBE_SMOKE = '1';
  args = args.filter((arg) => arg !== '--smoke');
}
if (args.includes('--e2e')) {
  env.VIBE_E2E_SCRIPT = path.join(root, 'scripts', 'e2e-login.js');
  env.VIBE_SCREENSHOT = 'e2e.png';
  args = args.filter((arg) => arg !== '--e2e');
}
if (args.includes('--e2e-launch')) {
  env.VIBE_E2E_SCRIPT = path.join(root, 'scripts', 'e2e-launch.js');
  env.VIBE_SCREENSHOT = 'e2e-launch.png';
  args = args.filter((arg) => arg !== '--e2e-launch');
}
if (args.includes('--e2e-settings')) {
  env.VIBE_E2E_SCRIPT = path.join(root, 'scripts', 'e2e-settings.js');
  env.VIBE_SCREENSHOT = 'e2e-settings.png';
  args = args.filter((arg) => arg !== '--e2e-settings');
}
if (args.includes('--e2e-logs')) {
  env.VIBE_E2E_SCRIPT = path.join(root, 'scripts', 'e2e-logs.js');
  env.VIBE_SCREENSHOT = 'e2e-logs.png';
  args = args.filter((arg) => arg !== '--e2e-logs');
}
if (args.includes('--e2e-logout')) {
  env.VIBE_E2E_SCRIPT = path.join(root, 'scripts', 'e2e-logout.js');
  env.VIBE_SCREENSHOT = 'e2e-logout.png';
  args = args.filter((arg) => arg !== '--e2e-logout');
}
if (args.includes('--e2e-modal')) {
  env.VIBE_E2E_SCRIPT = path.join(root, 'scripts', 'e2e-modal.js');
  env.VIBE_SCREENSHOT = 'e2e-modal.png';
  args = args.filter((arg) => arg !== '--e2e-modal');
}
if (args.includes('--e2e-builds')) {
  env.VIBE_E2E_SCRIPT = path.join(root, 'scripts', 'e2e-builds.js');
  env.VIBE_SCREENSHOT = 'e2e-builds.png';
  args = args.filter((arg) => arg !== '--e2e-builds');
}
if (args.includes('--e2e-auth')) {
  env.VIBE_E2E_SCRIPT = path.join(root, 'scripts', 'e2e-auth.js');
  env.VIBE_SCREENSHOT = 'e2e-auth.png';
  args = args.filter((arg) => arg !== '--e2e-auth');
}
if (args.includes('--e2e-catalog')) {
  env.VIBE_E2E_SCRIPT = path.join(root, 'scripts', 'e2e-catalog.js');
  env.VIBE_SCREENSHOT = 'e2e-catalog.png';
  args = args.filter((arg) => arg !== '--e2e-catalog');
}
if (args.includes('--e2e-welcome')) {
  env.VIBE_E2E_SCRIPT = path.join(root, 'scripts', 'e2e-welcome.js');
  env.VIBE_SCREENSHOT = 'e2e-welcome.png';
  args = args.filter((arg) => arg !== '--e2e-welcome');
}
if (args.includes('--e2e-install')) {
  env.VIBE_E2E_SCRIPT = path.join(root, 'scripts', 'e2e-install.js');
  env.VIBE_SCREENSHOT = 'e2e-install.png';
  args = args.filter((arg) => arg !== '--e2e-install');
}
if (args.includes('--e2e-beta')) {
  env.VIBE_E2E_SCRIPT = path.join(root, 'scripts', 'e2e-beta.js');
  env.VIBE_SCREENSHOT = 'e2e-beta.png';
  args = args.filter((arg) => arg !== '--e2e-beta');
}
if (args.includes('--no-sandbox')) {
  // Electron in this environment needs it; keep the flag but not duplicate.
}

// Flags alone (for example `VIBE_SMOKE=1 node scripts/run-electron.js`) used to
// leave Electron without an app path, so it opened the default Electron window
// and never quit. Always append the project entry point when no path was given.
if (!args.some((arg) => !arg.startsWith('-'))) args.push('.');

console.error(`[run-electron] data=${env.VIBE_DATA_DIR} userData=${env.VIBE_USER_DATA}`);
const result = spawnSync(electron, args.length ? args : ['.'], {
  cwd: root,
  env,
  stdio: 'inherit',
});
process.exitCode = result.status === null ? 1 : result.status;

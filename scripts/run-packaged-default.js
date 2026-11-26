const { spawnSync } = require('node:child_process');
const path = require('node:path');

const root = path.join(__dirname, '..');
const exe = path.join(root, 'dist', 'VibeLauncher', 'VibeLauncher.exe');
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
delete env.ELECTRON_NO_ATTACH_CONSOLE;
delete env.VIBE_DATA_DIR;
delete env.VIBE_USER_DATA;
env.VIBE_SMOKE = '1';
env.VIBE_SCREENSHOT = 'packaged-default-smoke.png';
const result = spawnSync(exe, ['--no-sandbox', '--disable-gpu'], { cwd: root, env, stdio: 'inherit' });
console.log('DEFAULT_PACKAGED_EXIT', result.status);
process.exitCode = result.status === null ? 1 : result.status;

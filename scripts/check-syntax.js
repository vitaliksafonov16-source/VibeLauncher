const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const roots = ['main.js', 'preload.js', 'src', 'ui/js', 'scripts'];
const files = [];
function walk(entry) {
  const full = path.resolve(entry);
  if (!fs.existsSync(full)) return;
  const stat = fs.statSync(full);
  if (stat.isDirectory()) {
    for (const name of fs.readdirSync(full)) {
      if (name === 'node_modules' || name === '.cache') continue;
      walk(path.join(full, name));
    }
  } else if (stat.isFile() && full.endsWith('.js')) {
    files.push(full);
  }
}
for (const root of roots) walk(root);
let failed = 0;
for (const file of files) {
  const result = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  if (result.status !== 0) {
    failed++;
    console.error(`FAIL ${path.relative(process.cwd(), file)}`);
    console.error(result.stderr || result.stdout);
  }
}
console.log(`checked ${files.length} files, ${failed} failed`);
process.exitCode = failed ? 1 : 0;

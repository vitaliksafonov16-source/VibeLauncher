const fs = require('node:fs');
const target = '\\\\?\\C:\\Users\\USERR\\OneDrive\\Документы\\deepseek-harness\\default-workspace\\VibeLauncher\\.runtime ';
try {
  fs.rmSync(target, { recursive: true, force: true });
  console.log('REMOVED', !fs.existsSync(target));
} catch (error) {
  console.error('FAILED', error.message);
  process.exitCode = 1;
}

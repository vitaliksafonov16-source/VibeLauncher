'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { NtExecutable, NtExecutableResource, Resource, Data } = require('resedit');
const { APP_VERSION, APP_BUILD } = require('../src/shared/constants');

const root = path.join(__dirname, '..');
const rootPackage = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const distRoot = path.join(root, 'dist');
const out = process.env.VIBE_BUILD_OUT ? path.resolve(process.env.VIBE_BUILD_OUT) : path.join(distRoot, 'VibeLauncher');
const electronDist = path.join(root, 'node_modules', 'electron', 'dist');

function assertSafeTarget(target) {
  const resolved = path.resolve(target);
  const insideDist = resolved.startsWith(path.resolve(distRoot) + path.sep);
  const tempStage = path.dirname(resolved) === path.resolve(os.tmpdir())
    && /^VibeLauncher-portable-build-[A-Za-z0-9-]+$/.test(path.basename(resolved));
  if (!insideDist && !tempStage) {
    throw new Error(`Refusing to delete outside dist: ${resolved}`);
  }
  return resolved;
}

if (!fs.existsSync(electronDist)) {
  throw new Error('Electron runtime not found. Run: npm install && node node_modules/electron/install.js');
}

const target = assertSafeTarget(out);
const isTempStage = path.dirname(target) === path.resolve(os.tmpdir());
const buildTarget = isTempStage
  ? target
  : path.join(distRoot, `.VibeLauncher-portable-${Date.now()}-${process.pid}`);
if (isTempStage && fs.existsSync(target)) {
  throw new Error(`Temporary build target already exists; choose a fresh path: ${target}`);
}
const existingData = path.join(target, 'data');
const dataBackup = path.join(distRoot, '.data-backup');
if (fs.existsSync(existingData)) {
  fs.rmSync(dataBackup, { recursive: true, force: true });
  try { fs.renameSync(existingData, dataBackup); } catch (error) {
    console.warn(`[build] Could not preserve existing data: ${error.message}`);
  }
}
let inPlace = false;
try {
  fs.rmSync(buildTarget, { recursive: true, force: true });
} catch (error) {
  if (!['EPERM', 'EBUSY', 'EACCES'].includes(error.code)) throw error;
  inPlace = true;
  console.warn(`[build] Target is locked (${error.code}); updating in place without deleting data.`);
}
fs.mkdirSync(distRoot, { recursive: true });
if (!inPlace) fs.mkdirSync(buildTarget, { recursive: true });

console.log(`[build] Copying Electron runtime to ${buildTarget}`);
fs.cpSync(electronDist, buildTarget, { recursive: true });

const appDir = path.join(buildTarget, 'resources', 'app');
const electronExe = path.join(buildTarget, 'electron.exe');
const appExe = path.join(buildTarget, 'VibeLauncher.exe');
if (!fs.existsSync(electronExe)) throw new Error(`electron.exe not found in ${buildTarget}`);
fs.copyFileSync(electronExe, appExe);
const portableExecutable = NtExecutable.from(fs.readFileSync(appExe));
const executableResources = NtExecutableResource.from(portableExecutable);
const versionInfo = Resource.VersionInfo.fromEntries(executableResources.entries)[0];
const languages = versionInfo?.getAllLanguagesForStringValues() || [];
const iconLanguage = languages[0]?.lang || 0x0409;
const iconFile = Data.IconFile.from(fs.readFileSync(path.join(root, 'build', 'icon.ico')));
Resource.IconGroupEntry.replaceIconsForResource(
  executableResources.entries,
  1,
  iconLanguage,
  iconFile.icons.map((icon) => icon.data),
);
executableResources.outputResource(portableExecutable);
fs.writeFileSync(appExe, Buffer.from(portableExecutable.generate()));
try { fs.rmSync(electronExe, { force: true }); } catch {}

fs.mkdirSync(appDir, { recursive: true });
for (const name of ['main.js', 'preload.js', 'src', 'resources', 'ui', 'build', 'docs', 'README.md', 'CHANGELOG.md', 'THIRD-PARTY.md', 'LICENSE']) {
  const source = path.join(root, name);
  if (!fs.existsSync(source)) continue;
  fs.cpSync(source, path.join(appDir, name), { recursive: true });
}

const appPackage = {
  name: 'vibelauncher',
  productName: 'VibeLauncher',
  version: APP_VERSION,
  description: `VibeLauncher ${APP_VERSION} - independent Minecraft launcher`,
  main: 'main.js',
  author: 'VibeLauncher',
  license: 'MIT',
  private: true,
  dependencies: {
    'adm-zip': rootPackage.dependencies['adm-zip'],
    '@azure/msal-node': rootPackage.dependencies['@azure/msal-node'],
  },
};
fs.writeFileSync(path.join(appDir, 'package.json'), JSON.stringify(appPackage, null, 2), 'utf8');
const appNodeModules = path.join(appDir, 'node_modules');
fs.mkdirSync(appNodeModules, { recursive: true });
const copiedPackages = new Set();
function resolvePackageDirectory(name, fromDirectory) {
  let directory = fromDirectory;
  while (directory.startsWith(root)) {
    const candidate = path.join(directory, 'node_modules', ...name.split('/'));
    if (fs.existsSync(path.join(candidate, 'package.json'))) return candidate;
    const parent = path.dirname(directory);
    if (parent === directory) break;
    directory = parent;
  }
  throw new Error(`Runtime dependency not installed: ${name}`);
}
function copyRuntimeDependency(name, fromDirectory = root) {
  const source = resolvePackageDirectory(name, fromDirectory);
  if (copiedPackages.has(source)) return;
  copiedPackages.add(source);
  const packageJson = JSON.parse(fs.readFileSync(path.join(source, 'package.json'), 'utf8'));
  const destination = path.join(appNodeModules, ...name.split('/'));
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.cpSync(source, destination, { recursive: true });
  for (const dependency of Object.keys(packageJson.dependencies || {})) {
    copyRuntimeDependency(dependency, source);
  }
}
for (const dependency of Object.keys(appPackage.dependencies)) copyRuntimeDependency(dependency);

fs.writeFileSync(path.join(appDir, 'build-info.json'), JSON.stringify({
  name: 'VibeLauncher',
  version: APP_VERSION,
  build: APP_BUILD,
  channel: 'Beta-Test',
  release: '2.0.0',
  packagedAt: new Date().toISOString(),
  electron: JSON.parse(fs.readFileSync(path.join(root, 'node_modules', 'electron', 'package.json'), 'utf8')).version,
}, null, 2), 'utf8');

fs.writeFileSync(path.join(buildTarget, 'VibeLauncher-launcher.cmd'), '@echo off\r\nstart "" "%~dp0VibeLauncher.exe" --no-sandbox --disable-gpu\r\n', 'utf8');
fs.writeFileSync(path.join(buildTarget, 'VibeLauncher.portable'), 'User data is stored beside this executable.\r\n', 'utf8');

fs.writeFileSync(path.join(buildTarget, 'README_FIRST.txt'), [
  'VibeLauncher Beta-Test (2.0.0)',
  '',
  'Запуск: VibeLauncher.exe',
  'Если exe не запускается на вашем профиле Windows, используйте VibeLauncher-launcher.cmd (запускает с --no-sandbox --disable-gpu).',
  'Портативная сборка хранит данные в папке data рядом с VibeLauncher.exe. Setup хранит их в %APPDATA%\\VibeLauncher и не удаляет при деинсталляции.',
  'Для запуска Minecraft нужна Java 8/17/21/25 — лаунчер найдёт её или скачает Temurin JRE.',
  'Аккаунты VibeLauncher локальные и не являются лицензией Minecraft.',
  '',
  'Логи: data\\logs (или %APPDATA%\\VibeLauncher\\logs)',
  'Настройки и база: data\\config, data\\launcher.db',
  '',
  'Windows SmartScreen может показать предупреждение, потому что сборка не подписана.',
].join('\r\n'), 'utf8');

if (process.env.VIBE_SKIP_DATA_RESTORE !== '1' && fs.existsSync(dataBackup)) {
  try { fs.renameSync(dataBackup, path.join(buildTarget, 'data')); } catch (error) {
    console.warn(`[build] Could not restore existing data: ${error.message}`);
  }
}

if (buildTarget !== target) {
  try {
    if (fs.existsSync(target)) fs.rmSync(target, { recursive: true, force: true });
    fs.renameSync(buildTarget, target);
    console.log(`[build] Finalized portable output: ${target}`);
  } catch (error) {
    console.warn(`[build] Could not finalize packaged build at ${target}: ${error.message}`);
    try {
      if (fs.existsSync(target)) fs.rmSync(target, { recursive: true, force: true });
      fs.cpSync(buildTarget, target, { recursive: true });
      console.log(`[build] Copied staged build to ${target}`);
      try { fs.rmSync(buildTarget, { recursive: true, force: true }); } catch {}
    } catch (copyError) {
      console.log(`[build] Keeping staged portable output at ${buildTarget}`);
    }
  }
}

console.log(`[build] Packaged VibeLauncher ${APP_VERSION} (${APP_BUILD})`);
console.log(`[build] Executable: ${path.join(target, 'VibeLauncher.exe')}`);
console.log(`[build] App payload: ${path.join(target, 'resources', 'app')}`);


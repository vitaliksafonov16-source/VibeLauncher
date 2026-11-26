'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  WINDOWS_ENV,
  evaluateRules,
  mavenPath,
  nativeCategory,
  nativeClassifier,
  versionRangeMatches,
  flattenArguments,
} = require('../src/main/MinecraftRules');
const { buildArguments } = require('../src/main/LaunchManager');
const { AppPaths } = require('../src/main/AppPaths');

function detailsFile(name) {
  return JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', name), 'utf8'));
}

test('evaluates Mojang rules including version ranges', () => {
  assert.equal(evaluateRules([]), true);
  assert.equal(evaluateRules([{ action: 'allow', os: { name: 'windows' } }]), true);
  assert.equal(evaluateRules([{ action: 'allow', os: { name: 'osx' } }]), false);
  assert.equal(evaluateRules([
    { action: 'allow' },
    { action: 'disallow', os: { name: 'osx' } },
  ]), true);
  assert.equal(versionRangeMatches({ min: '10.0.17134' }, '10.0.26200'), true);
  assert.equal(versionRangeMatches({ max: '10.0.17134' }, '10.0.26200'), false);
});

test('creates Maven paths and native categories', () => {
  assert.equal(mavenPath('org.lwjgl:lwjgl:3.3.2'), 'org/lwjgl/lwjgl/3.3.2/lwjgl-3.3.2.jar');
  assert.equal(mavenPath('org.lwjgl:lwjgl:3.3.2:natives-windows'), 'org/lwjgl/lwjgl/3.3.2/lwjgl-3.3.2-natives-windows.jar');
  assert.equal(nativeCategory({ name: 'org.lwjgl:lwjgl:3.4.3:natives-windows' }), 'java');
  assert.equal(nativeCategory({ name: 'org.lwjgl:lwjgl-stb:3.4.3:natives-windows' }), 'lwjgl');
  assert.equal(nativeCategory({ name: 'net.java.dev.jna:jna:5.17.0:natives-windows' }), 'jna');
  assert.equal(nativeCategory({ name: 'io.netty:netty-transport-native-unix-common:4.2.16.Final:natives-windows' }), 'netty');
  assert.equal(nativeClassifier({ name: 'org.lwjgl:lwjgl:3.4.3:natives-windows' }), 'natives-windows');
  assert.equal(nativeClassifier({ name: 'org.lwjgl:lwjgl:3.4.3:natives-windows-arm64' }), null);
});

test('flattens argument rules', () => {
  const args = flattenArguments([
    '--one',
    { rules: [{ action: 'allow', features: { is_demo_user: true } }], value: '--demo' },
    { rules: [{ action: 'allow', os: { name: 'windows' } }], value: ['--two', '2'] },
  ]);
  assert.deepEqual(args, ['--one', '--two', '2']);
});

test('builds modern launch arguments with native paths and empty xuid', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vibe-args-'));
  const paths = new AppPaths(root, root);
  paths.ensureGame(root);
  const details = detailsFile('1.20.4.json');
  const built = buildArguments({
    details,
    gameDir: root,
    paths,
    memoryMb: 4096,
    account: { username: 'AlphaTester' },
    javaMajor: 17,
  });
  assert.equal(built.mainClass, 'net.minecraft.client.main.Main');
  assert.ok(built.jvmArgs.includes('-Xmx4096M'));
  assert.ok(built.jvmArgs.some((arg) => arg.startsWith('-Djava.library.path=')));
  assert.ok(built.gameArgs.includes('--assetIndex'));
  assert.ok(built.gameArgs.includes('--xuid'));
  const xuidIndex = built.gameArgs.indexOf('--xuid');
  assert.equal(built.gameArgs[xuidIndex + 1], '');
  assert.ok(built.gameArgs.includes('AlphaTester'));
  assert.ok(built.classpath.includes('1.20.4.jar'));
  fs.rmSync(root, { recursive: true, force: true });
});

test('builds legacy arguments with game_assets resources path', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vibe-args-old-'));
  const paths = new AppPaths(root, root);
  paths.ensureGame(root);
  const details = detailsFile('b1.7.3.json');
  const built = buildArguments({
    details,
    gameDir: root,
    paths,
    memoryMb: 1024,
    account: { username: 'ClassicUser' },
    javaMajor: 8,
  });
  assert.equal(built.mainClass, 'net.minecraft.launchwrapper.Launch');
  const gameDirIndex = built.gameArgs.indexOf('--gameDir');
  assert.equal(built.gameArgs[gameDirIndex + 1], root);
  const assetsIndex = built.gameArgs.indexOf('--assetsDir');
  assert.equal(built.gameArgs[assetsIndex + 1], path.join(root, 'resources'));
  assert.ok(built.jvmArgs.includes('-Xmx1024M'));
  fs.rmSync(root, { recursive: true, force: true });
});

test('uses default-user-jvm for the newest manifest format', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vibe-args-new-'));
  const paths = new AppPaths(root, root);
  paths.ensureGame(root);
  const details = detailsFile('26.3.json');
  const built = buildArguments({
    details,
    gameDir: root,
    paths,
    memoryMb: 2048,
    account: { username: 'AlphaTester' },
    javaMajor: 25,
  });
  assert.ok(built.jvmArgs.includes('-XX:+UseZGC'));
  assert.ok(built.jvmArgs.some((arg) => arg.includes('natives\\java') || arg.includes('natives/java')));
  assert.ok(built.gameArgs.includes('--clientId'));
  fs.rmSync(root, { recursive: true, force: true });
});

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { buildArguments, createSecretRedactor } = require('../src/main/LaunchManager');

const gameDir = path.join('C:\\', 'vibe-game');
const paths = {
  librariesDir: (dir) => path.join(dir, 'libraries'),
  versionClientJar: (id, dir) => path.join(dir, 'versions', id, `${id}.jar`),
  assetIndexesDir: (dir) => path.join(dir, 'assets', 'indexes'),
  assetsDir: (dir) => path.join(dir, 'assets'),
  legacyResourcesDir: (dir) => path.join(dir, 'resources'),
  virtualAssetsDir: (id, dir) => path.join(dir, 'assets', 'virtual', id),
  nativesDir: (id, dir) => path.join(dir, 'versions', id, 'natives'),
};

function details() {
  return {
    id: '1.21.1',
    type: 'release',
    libraries: [],
    assets: '1.21',
    mainClass: 'net.minecraft.client.main.Main',
    arguments: {
      jvm: ['-cp', '${classpath}'],
      game: [
        '--username', '${auth_player_name}',
        '--uuid', '${auth_uuid}',
        '--accessToken', '${auth_access_token}',
        '--userType', '${user_type}',
        '--xuid', '${auth_xuid}',
        '--clientId', '${clientid}',
      ],
    },
  };
}

test('Microsoft launch arguments use real Minecraft identity and never generate an offline UUID', () => {
  const built = buildArguments({
    details: details(),
    gameDir,
    paths,
    memoryMb: 4096,
    javaMajor: 21,
    account: {
      provider: 'microsoft',
      username: 'MinecraftTester',
      uuid: '01234567-89ab-cdef-0123-456789abcdef',
      xuid: '2533274790000000',
      accessToken: 'minecraft-access-token',
    },
  });
  assert.deepEqual(built.gameArgs, [
    '--username', 'MinecraftTester',
    '--uuid', '0123456789abcdef0123456789abcdef',
    '--accessToken', 'minecraft-access-token',
    '--userType', 'msa',
    '--xuid', '2533274790000000',
    '--clientId', '1169d87d-0ba9-4adb-bedc-38bc35d394ce',
  ]);
});

test('Microsoft launch arguments reject incomplete authentication data', () => {
  assert.throws(() => buildArguments({
    details: details(),
    gameDir,
    paths,
    memoryMb: 4096,
    javaMajor: 21,
    account: { provider: 'microsoft', username: 'MinecraftTester', uuid: '0123456789abcdef0123456789abcdef' },
  }), /Выполните вход снова/);
});

test('Microsoft access token is redacted even when game output splits it across chunks', () => {
  const token = 'sensitive-minecraft-token';
  const redact = createSecretRedactor([token]);
  const output = [
    redact(`Game output: ${token.slice(0, 10)}`),
    redact(`${token.slice(10)} was rejected\n`),
    redact('', true),
  ].join('');
  assert.equal(output.includes(token), false);
  assert.match(output, /\[REDACTED\]/);
});

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { ElyByAuthProvider } = require('../src/main/auth/ElyByAuthProvider');

function makeProvider(http) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vibe-elyby-'));
  const paths = { elybySessionFile: () => path.join(dir, 'elyby-session.json') };
  const accounts = { logout: async () => ({ ok: true }), getActiveUser: () => null };
  return { provider: new ElyByAuthProvider({ paths, http, logger: null, accounts }), dir };
}

test('Ely.by login, session restore and launch account', async () => {
  let calls = 0;
  const http = {
    async fetch(url, options) {
      calls++;
      assert.match(url, /authserver\.ely\.by/);
      assert.equal(options.method, 'POST');
      const body = JSON.parse(options.body);
      if (url.endsWith('/auth/authenticate')) {
        assert.equal(body.username, 'ElyTester');
        assert.equal(body.password, 'pass123');
      } else {
        assert.equal(url, 'https://authserver.ely.by/auth/refresh');
      }
      return {
        ok: true,
        status: 200,
        async text() {
          return JSON.stringify({
            accessToken: `token-${calls}`,
            clientToken: body.clientToken,
            selectedProfile: { id: '0123456789abcdef0123456789abcdef', name: 'ElyTester' },
          });
        },
      };
    },
  };
  const { provider, dir } = makeProvider(http);
  const user = await provider.login({ username: 'ElyTester', password: 'pass123' });
  assert.equal(user.username, 'ElyTester');
  assert.equal(user.provider, 'elyby');
  assert.equal(user.uuid, '01234567-89ab-cdef-0123-456789abcdef');
  assert.equal(provider.getLaunchAccount().accessToken, 'token-1');
  assert.ok(fs.existsSync(path.join(dir, 'elyby-session.json')));

  const restored = makeProvider(http);
  // Use the same session file to simulate a fresh process.
  fs.copyFileSync(path.join(dir, 'elyby-session.json'), path.join(restored.dir, 'elyby-session.json'));
  const again = await restored.provider.restore();
  assert.equal(again.username, 'ElyTester');
  assert.ok(restored.provider.getLaunchAccount().accessToken);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(restored.dir, { recursive: true, force: true });
});

test('Ely.by reports 2FA and bad credentials clearly', async () => {
  const http = {
    async fetch() {
      return {
        ok: false,
        status: 401,
        async text() {
          return JSON.stringify({ error: 'ForbiddenOperationException', errorMessage: 'Account protected with two factor auth.' });
        },
      };
    },
  };
  const { provider, dir } = makeProvider(http);
  await assert.rejects(
    () => provider.login({ username: 'ElyTester', password: 'pass123' }),
    (error) => error.code === 'ELYBY_2FA' && /двухфактор/i.test(error.message),
  );
  fs.rmSync(dir, { recursive: true, force: true });
});

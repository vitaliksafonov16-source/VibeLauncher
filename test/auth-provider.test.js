'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { AuthProviderRegistry } = require('../src/main/auth/AuthProvider');
const { MicrosoftAuthProvider } = require('../src/main/auth/MicrosoftAuthProvider');

test('Microsoft provider is registered as an official sign-in provider without assuming a license', () => {
  const provider = new MicrosoftAuthProvider();
  const registry = new AuthProviderRegistry([provider]);
  const description = registry.list()[0];
  assert.equal(description.id, 'microsoft');
  assert.equal(description.available, true);
  assert.equal(description.licensed, false);
  assert.equal(provider.getPublicState().user, null);
});

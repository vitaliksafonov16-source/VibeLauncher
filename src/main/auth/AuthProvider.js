'use strict';

class AuthProviderError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'AuthProviderError';
    this.code = code;
  }
}

class AuthProvider {
  constructor({ id, displayName, kind, licensed, available, reason = null }) {
    this.id = id;
    this.displayName = displayName;
    this.kind = kind;
    this.licensed = Boolean(licensed);
    this.available = Boolean(available);
    this.reason = reason;
  }

  describe() {
    return {
      id: this.id,
      displayName: this.displayName,
      kind: this.kind,
      licensed: this.licensed,
      available: this.available,
      reason: this.reason,
    };
  }

  async authenticate() {
    throw new AuthProviderError('NOT_IMPLEMENTED', `Провайдер ${this.id} не поддерживает вход.`);
  }

  async register() {
    throw new AuthProviderError('NOT_SUPPORTED', `Провайдер ${this.id} не поддерживает регистрацию.`);
  }

  async restore() {
    return null;
  }

  async logout() {
    return { ok: true };
  }
}

class AuthProviderRegistry {
  constructor(providers = []) {
    this.providers = new Map();
    for (const provider of providers) this.register(provider);
  }

  register(provider) {
    if (!(provider instanceof AuthProvider)) throw new TypeError('AuthProvider expected');
    this.providers.set(provider.id, provider);
    return provider;
  }

  get(id) {
    return this.providers.get(id) || null;
  }

  list() {
    return [...this.providers.values()].map((provider) => provider.describe());
  }
}

module.exports = { AuthProvider, AuthProviderRegistry, AuthProviderError };

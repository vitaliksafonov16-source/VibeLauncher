'use strict';

const { AuthProvider } = require('./AuthProvider');

class LocalVibeAuthProvider extends AuthProvider {
  constructor(accounts) {
    super({
      id: 'vibelauncher',
      displayName: 'VibeLauncher (local)',
      kind: 'local',
      licensed: false,
      available: true,
    });
    this.accounts = accounts;
  }

  authenticate(credentials) {
    return this.accounts.login(credentials);
  }

  register(credentials) {
    return this.accounts.register(credentials);
  }

  restore() {
    return this.accounts.restore();
  }

  logout() {
    return this.accounts.logout();
  }
}

module.exports = { LocalVibeAuthProvider };

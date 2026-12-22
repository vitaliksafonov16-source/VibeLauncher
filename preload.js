'use strict';

const { contextBridge, ipcRenderer } = require('electron');

const EVENT_CHANNELS = new Set([
  'install:progress',
  'launch:progress',
  'launch:log',
  'launch:exit',
  'java:progress',
  'app:log',
  'auth:microsoft-progress',
  'auth:session-updated',
  'pack:progress',
  'vivo:progress',
]);

function invoke(channel, payload) {
  return ipcRenderer.invoke(channel, payload);
}

contextBridge.exposeInMainWorld('vibe', {
  info: () => invoke('app:info'),
  version: () => invoke('app:version'),
  update: {
    check: (data) => invoke('update:check', data || {}),
    install: (data) => invoke('update:install', data || {}),
    onAvailable: (callback) => {
      const listener = (_event, data) => callback(data);
      ipcRenderer.on('update:available', listener);
      return () => ipcRenderer.removeListener('update:available', listener);
    },
  },
  auth: {
    session: () => invoke('auth:session'),
    register: (data) => invoke('auth:register', data),
    login: (data) => invoke('auth:login', data),
    elybyLogin: (data) => invoke('auth:elyby-login', data),
    microsoftState: () => invoke('auth:microsoft-state'),
    microsoftLogin: () => invoke('auth:microsoft-login'),
    microsoftCancel: () => invoke('auth:microsoft-cancel'),
    microsoftCallback: (data) => invoke('auth:microsoft-callback', data),
    microsoftLogout: () => invoke('auth:microsoft-logout'),
    microsoftRestore: () => invoke('auth:microsoft-restore'),
    logout: () => invoke('auth:logout'),
    accounts: () => invoke('auth:accounts'),
    recentSessions: () => invoke('auth:recent-sessions'),
    restoreProvider: (provider) => invoke('auth:restore-provider', { provider }),
    providers: () => invoke('auth:providers'),
  },
  skins: {
    list: () => invoke('skins:list'),
    import: () => invoke('skins:import'),
    remove: (id) => invoke('skins:remove', { id }),
    apply: (id, variant) => invoke('skins:apply', { id, variant }),
    installMod: (data) => invoke('skins:install-mod', data),
    modStatus: (data) => invoke('skins:mod-status', data),
    account: (data) => invoke('skins:account', data),
    accountAvatar: (data) => invoke('skins:account-avatar', data),
  },
  music: {
    list: () => invoke('music:list'),
    import: () => invoke('music:import'),
    remove: (id) => invoke('music:remove', { id }),
    openFolder: () => invoke('music:open-folder'),
    openYandex: () => invoke('music:open-yandex'),
    openSource: (source) => invoke('music:open-source', { source }),
    smtc: (data) => invoke('music:smtc', data),
  },
  versions: {
    list: (options) => invoke('versions:list', options),
    details: (data) => invoke('versions:details', data),
    status: (data) => invoke('versions:status', data),
  },
  install: {
    start: (data) => invoke('install:start', data),
    verify: (data) => invoke('install:verify', data),
    cancel: () => invoke('install:cancel'),
  },
  launch: {
    start: (data) => invoke('launch:start', data),
    stop: () => invoke('launch:stop'),
    state: () => invoke('launch:state'),
  },
  theme: {
    setIcon: (data) => invoke('theme:set-icon', data),
  },
  settings: {
    get: () => invoke('settings:get'),
    save: (data) => invoke('settings:save', data),
    chooseGameDir: () => invoke('settings:chooseGameDir'),
    choosePanorama: () => invoke('settings:choosePanorama'),
    autoPanorama: () => invoke('settings:autoPanorama'),
    panorama: () => invoke('settings:panorama'),
    chooseJava: () => invoke('settings:chooseJava'),
    detectJava: () => invoke('settings:detectJava'),
    downloadJava: (data) => invoke('settings:downloadJava', data),
  },
  logs: {
    list: () => invoke('logs:list'),
    read: (data) => invoke('logs:read', data),
    openFolder: () => invoke('logs:openFolder'),
  },
  app: {
    openDataFolder: () => invoke('app:openDataFolder'),
    openPath: (data) => invoke('app:openPath', data),
    quit: () => invoke('app:quit'),
  },
  window: {
    minimize: () => invoke('window:minimize'),
    maximize: () => invoke('window:maximize'),
    close: () => invoke('window:close'),
    state: () => invoke('window:state'),
    setGlass: (data) => invoke('window:set-glass', data),
  },
  packs: {
    list: () => invoke('packs:list'),
    open: (data) => invoke('packs:open', data),
  },
  builds: {
    openFolder: (data) => invoke('builds:folder', data),
    remove: (data) => invoke('builds:remove', data),
  },
  content: {
    scan: (data) => invoke('content:scan', data),
    open: (data) => invoke('content:open', data),
    importPack: (data) => invoke('content:import-pack', data),
    toggleMods: (data) => invoke('content:mods-toggle', data),
    toggleMod: (data) => invoke('content:mod-toggle', data),
  },
  modrinth: {
    search: (data) => invoke('modrinth:search', data),
    install: (data) => invoke('modrinth:install', data),
    installModpack: (data) => invoke('modrinth:install-modpack', data),
  },
  vivo: {
    status: () => invoke('vivo:status'),
    download: () => invoke('vivo:download'),
    build: (data) => invoke('vivo:build', data),
    chat: (data) => invoke('vivo:chat', data),
  },
  loaders: {
    performance: (data) => invoke('loaders:performance', data),
    forge: (data) => invoke('loaders:forge', data),
    state: (data) => invoke('loaders:state', data),
    switch: (data) => invoke('loaders:switch', data),
  },
  on(channel, callback) {
    if (!EVENT_CHANNELS.has(channel) || typeof callback !== 'function') return () => {};
    const listener = (_event, data) => callback(data);
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  },
  ready: () => ipcRenderer.send('renderer:ready'),
});

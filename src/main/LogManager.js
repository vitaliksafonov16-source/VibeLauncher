'use strict';

const { Logger } = require('./Logger');
const { tailFile } = require('./Util');
const path = require('node:path');
const fs = require('node:fs');

/**
 * Launcher-wide logging facade: launcher log plus access to game logs.
 * `Logger` owns the append/rotate/notify mechanics; `LogManager` adds the
 * game-log surface used by IPC and keeps one object for both concerns.
 */
class LogManager extends Logger {
  constructor(logFile, { onLine, paths } = {}) {
    super(logFile, { onLine });
    this.paths = paths;
  }

  listGameLogs() {
    return this.paths ? this.paths.gameLogs() : [];
  }

  readGameLog(name, maxBytes = 512 * 1024) {
    if (!this.paths) throw new Error('LogManager has no paths');
    if (name === 'launcher' || name === 'launcher.log') {
      return { name: 'launcher.log', text: tailFile(this.logFile, maxBytes), path: this.logFile };
    }
    if (!name || name.includes('..') || name.includes('/') || name.includes('\\') || !/^[A-Za-z0-9._-]+\.log$/.test(name)) {
      throw new Error('Некорректное имя лога.');
    }
    const file = path.join(this.paths.logsDir, name);
    if (!fs.existsSync(file)) throw new Error('Лог не найден.');
    return { name: path.basename(file), text: tailFile(file, maxBytes), path: file };
  }
}

module.exports = { LogManager };

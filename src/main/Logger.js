'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { ensureDir } = require('./Util');

class Logger {
  constructor(logFile, { onLine } = {}) {
    this.logFile = logFile;
    this.onLine = onLine;
    ensureDir(path.dirname(logFile));
    this.rotateIfNeeded();
  }

  rotateIfNeeded() {
    try {
      const stat = fs.statSync(this.logFile);
      if (stat.size > 5 * 1024 * 1024) {
        const backup = `${this.logFile}.1`;
        try { fs.rmSync(backup, { force: true }); } catch {}
        fs.renameSync(this.logFile, backup);
      }
    } catch {}
  }

  write(level, scope, message, extra) {
    const timestamp = new Date().toISOString();
    let text = extra === undefined ? String(message) : `${message} ${typeof extra === 'string' ? extra : JSON.stringify(extra)}`;
    text = text.replace(/\r?\n/g, '\n');
    const line = `[${timestamp}] [${level.toUpperCase()}] [${scope}] ${text}\n`;
    try {
      fs.appendFileSync(this.logFile, line, 'utf8');
    } catch {}
    if (this.onLine) {
      try { this.onLine({ timestamp, level, scope, message: text }); } catch {}
    }
    return line;
  }

  info(scope, message, extra) { return this.write('info', scope, message, extra); }
  warn(scope, message, extra) { return this.write('warn', scope, message, extra); }
  error(scope, message, extra) {
    if (extra instanceof Error) return this.write('error', scope, `${message}: ${extra.stack || extra.message}`);
    return this.write('error', scope, message, extra);
  }
  debug(scope, message, extra) { return this.write('debug', scope, message, extra); }
}

module.exports = { Logger };

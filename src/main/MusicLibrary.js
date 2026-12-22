'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { pathToFileURL } = require('node:url');
const { ensureDir } = require('./Util');
const execFileAsync = promisify(execFile);

const AUDIO_EXTENSIONS = new Set(['.mp3', '.ogg', '.wav', '.flac', '.m4a', '.aac']);
const BUILTIN_TITLES = {
  '01-menu-of-tomorrow.mp3': 'Menu of Tomorrow',
  '02-nostalgic-digital-exploration.mp3': 'Nostalgic Digital Exploration',
  '03-interface-pulse.mp3': 'Interface Pulse',
};

class MusicLibrary {
  constructor({ paths, logger, appRoot }) {
    this.paths = paths;
    this.logger = logger;
    this.builtinDir = path.join(appRoot, 'resources', 'music');
    const embeddedSmtc = path.join(appRoot, 'resources', 'smtc.ps1');
    const localSmtc = path.join(paths.launcherDir, 'smtc.ps1');
    try {
      if (fs.existsSync(embeddedSmtc)) {
        fs.writeFileSync(localSmtc, fs.readFileSync(embeddedSmtc));
      }
    } catch (error) {
      this.logger?.warn('music', 'Could not stage SMTC helper', error);
    }
    this.smtcScript = fs.existsSync(localSmtc) ? localSmtc : embeddedSmtc;
    this.musicDir = path.join(paths.dataRoot, 'music');
    ensureDir(this.musicDir);
    this.ensureBuiltins();
  }

  ensureBuiltins() {
    try {
      if (!fs.existsSync(this.builtinDir)) return;
      for (const name of fs.readdirSync(this.builtinDir)) {
        if (!AUDIO_EXTENSIONS.has(path.extname(name).toLowerCase())) continue;
        const target = path.join(this.musicDir, name);
        if (!fs.existsSync(target)) fs.writeFileSync(target, fs.readFileSync(path.join(this.builtinDir, name)));
      }
    } catch (error) {
      this.logger?.warn('music', 'Could not copy built-in music', error);
    }
  }

  list() {
    const tracks = [];
    try {
      for (const name of fs.readdirSync(this.musicDir)) {
        const ext = path.extname(name).toLowerCase();
        if (!AUDIO_EXTENSIONS.has(ext)) continue;
        const file = path.join(this.musicDir, name);
        const stat = fs.statSync(file);
        if (!stat.isFile()) continue;
        const dot = name.lastIndexOf('.');
        const title = BUILTIN_TITLES[name.toLowerCase()]
          || (dot > 0 ? name.slice(0, dot) : name).replace(/^\d+[-_. ]*/, '').replace(/[-_]+/g, ' ');
        tracks.push({
          id: name,
          title,
          artist: BUILTIN_TITLES[name.toLowerCase()] ? 'VibeLauncher' : 'Локальная музыка',
          url: pathToFileURL(file).href,
          size: stat.size,
        });
      }
    } catch (error) {
      this.logger?.warn('music', 'Could not list music', error);
    }
    return tracks.sort((a, b) => a.title.localeCompare(b.title, 'ru'));
  }

  importFiles(files) {
    const added = [];
    for (const source of files) {
      if (!AUDIO_EXTENSIONS.has(path.extname(source).toLowerCase())) continue;
      const base = path.basename(source).replace(/[\\/:*?"<>|]/g, '_');
      let target = path.join(this.musicDir, base);
      let index = 2;
      while (fs.existsSync(target)) {
        const ext = path.extname(base);
        target = path.join(this.musicDir, `${path.basename(base, ext)} (${index++})${ext}`);
      }
      fs.copyFileSync(source, target);
      added.push(path.basename(target));
    }
    return { added, tracks: this.list() };
  }

  async smtc(action = 'status', position = -1, source = '', group = '') {
    if (!fs.existsSync(this.smtcScript)) return { active: false };
    const args = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', this.smtcScript, '-Action', String(action || 'status')];
    if (Number.isFinite(position) && position >= 0) args.push('-Position', String(position));
    if (source) args.push('-Source', String(source));
    if (group) args.push('-Group', String(group));
    try {
      const { stdout } = await execFileAsync('powershell.exe', args, {
        windowsHide: true,
        timeout: 14000,
        maxBuffer: 4 * 1024 * 1024,
      });
      const parsed = JSON.parse(stdout.trim());
      return parsed && typeof parsed === 'object' ? parsed : { active: false };
    } catch (error) {
      this.logger?.warn('music', 'SMTC helper failed', error.message);
      return { active: false, error: error.message };
    }
  }

  remove(id) {
    const safe = path.basename(String(id || ''));
    const target = path.join(this.musicDir, safe);
    if (!fs.existsSync(target)) return { removed: false };
    fs.rmSync(target, { force: true });
    return { removed: true };
  }
}

module.exports = { MusicLibrary, AUDIO_EXTENSIONS };

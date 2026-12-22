import { call, vibe } from './api.js';
import { coverForTrack, coverForSmtc } from './covers.mjs';

const STORAGE_VOLUME = 'vibe.player.volume';
const STORAGE_TRACK = 'vibe.player.track';
const SOURCE_LABELS = { local: 'LOCAL', yandex: 'YANDEX', spotify: 'SPOTIFY', system: 'MEDIA' };
const SERVICE_TITLES = { yandex: 'Яндекс Музыка', spotify: 'Spotify', '': 'Системная музыка' };

function formatTime(value) {
  if (!Number.isFinite(value) || value < 0) return '0:00';
  const total = Math.floor(value);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

function readStorage(key, fallback = null) {
  try {
    const value = window.localStorage.getItem(key);
    return value === null ? fallback : value;
  } catch {
    return fallback;
  }
}

function writeStorage(key, value) {
  try { window.localStorage.setItem(key, String(value)); } catch {}
}

function makeElement(tag, className, text = '') {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text) element.textContent = text;
  return element;
}

export class MusicPlayer {
  constructor({ notify }) {
    this.notify = notify;
    this.tracks = [];
    this.index = 0;
    this.dragging = false;
    this.mode = 'local';
    this.yandexTimer = null;
    this.yandexInfo = null;
    this.yandexSource = '';
    this.yandexGroup = '';
    this.sourceChoice = 'local';
    this.yandexThumb = '';
    this.yandexThumbKey = '';
    this.yandexFailures = 0;
    this.audio = new Audio();
    this.audio.preload = 'metadata';
    const savedVolume = Number(readStorage(STORAGE_VOLUME, 70));
    const volumePercent = Number.isFinite(savedVolume) ? Math.max(0, Math.min(100, savedVolume)) : 70;
    this.audio.volume = volumePercent / 100;
    this.visualAudio = null;
    this.visualContext = null;
    this.visualAnalyser = null;
    this.visualSource = null;
    this.visualFrame = 0;
    this.visualLast = 0;
    this.visualSilent = 0;
    this.visualSynthetic = false;
    this.frequency = null;
    this.toggle = document.getElementById('playerToggle');
    this.title = document.getElementById('playerTitle');
    this.artist = document.getElementById('playerArtist');
    this.cover = document.getElementById('playerCover');
    this.seek = document.getElementById('playerSeek');
    this.volume = document.getElementById('playerVolume');
    this.current = document.getElementById('playerCurrent');
    this.duration = document.getElementById('playerDuration');
    this.panel = document.getElementById('miniPlayer');
    this.expand = document.getElementById('playerExpand');
    this.visual = document.getElementById('playerVisual');
    this.bars = this.visual ? [...this.visual.querySelectorAll('i')] : [];
    if (this.volume) {
      this.volume.value = String(Math.round(volumePercent));
      this.audio.volume = volumePercent / 100;
    }
    this.buildExtraUi();
    this.bind();
    this.load();
  }

  buildExtraUi() {
    if (!this.panel) return;
    const panelBody = this.panel.querySelector('.tb-player-panel');
    if (!panelBody) return;

    const now = makeElement('div', 'player-now');
    const art = makeElement('span', 'player-now-art');
    this.bigCover = document.createElement('img');
    this.bigCover.alt = '';
    this.bigCover.hidden = true;
    art.append(this.bigCover);
    const nowCopy = makeElement('div', 'player-now-copy');
    this.panelTitle = makeElement('strong', '', 'VibeLauncher Radio');
    this.panelArtist = makeElement('small', '', 'Пиксельный плеер');
    nowCopy.append(this.panelTitle, this.panelArtist);
    now.append(art, nowCopy);
    panelBody.prepend(now);

    const sourceRow = makeElement('div', 'player-source-row');
    this.sourceBadge = makeElement('span', 'player-source-badge', 'LOCAL');
    this.sourceSelect = document.createElement('select');
    this.sourceSelect.className = 'player-source-select';
    this.sourceSelect.setAttribute('aria-label', 'Источник музыки');
    const options = [
      ['local', 'Локальная музыка'],
      ['yandex', 'Яндекс Музыка'],
      ['spotify', 'Spotify'],
      ['system', 'Браузеры и другие плееры'],
    ];
    for (const [value, label] of options) {
      const option = makeElement('option', '', label);
      option.value = value;
      this.sourceSelect.append(option);
    }

    this.sessionSelect = document.createElement('select');
    this.sessionSelect.className = 'player-source-select player-session-select';
    this.sessionSelect.setAttribute('aria-label', 'Медиа-сессия');
    this.sessionSelect.hidden = true;
    sourceRow.append(this.sourceBadge, this.sourceSelect, this.sessionSelect);

    this.playlist = makeElement('div', 'player-playlist');
    this.playlist.setAttribute('aria-label', 'Плейлист');

    const extras = panelBody.querySelector('.player-extras');
    panelBody.insertBefore(sourceRow, extras || null);
    if (extras) panelBody.insertBefore(this.playlist, extras);
    else panelBody.append(this.playlist);
  }

  bind() {
    this.toggle.addEventListener('click', () => this.mode === 'yandex' ? this.toggleYandexAction() : this.playPause());
    document.getElementById('playerPrev').addEventListener('click', () => this.mode === 'yandex' ? this.yandexAction('prev') : this.step(-1));
    document.getElementById('playerNext').addEventListener('click', () => this.mode === 'yandex' ? this.yandexAction('next') : this.step(1));
    document.getElementById('playerImport').addEventListener('click', () => this.importMusic());
    document.getElementById('playerFolder').addEventListener('click', () => call(vibe.music.openFolder()).catch((error) => this.notify(error.message, 'error')));
    document.getElementById('playerYandex').addEventListener('click', () => this.toggleService('yandex'));
    document.getElementById('playerSpotify')?.addEventListener('click', () => this.toggleService('spotify'));
    this.sourceSelect?.addEventListener('change', () => {
      const value = this.sourceSelect.value;
      if (value === 'local') {
        this.stopYandex();
        return;
      }
      this.yandexSource = '';
      const group = value === 'yandex' ? 'yandex' : (value === 'spotify' ? 'spotify' : '');
      this.startYandex('', group);
    });
    this.sessionSelect?.addEventListener('change', () => {
      this.yandexSource = this.sessionSelect.value || '';
      this.yandexGroup = '';
      this.yandexThumb = '';
      this.yandexTick();
    });
    this.playlist?.addEventListener('click', (event) => {
      const row = event.target.closest('[data-player-track], [data-player-session]');
      if (!row) return;
      if (row.dataset.playerTrack) {
        const target = this.tracks.findIndex((track) => track.id === row.dataset.playerTrack);
        if (target >= 0) this.select(target, true);
        return;
      }
      if (row.dataset.playerSession) {
        this.yandexSource = row.dataset.playerSession;
        this.yandexGroup = '';
        this.yandexThumb = '';
        if (this.mode !== 'yandex') this.startYandex(this.yandexSource, '');
        else this.yandexTick();
      }
    });
    this.expand?.addEventListener('click', (event) => {
      event.stopPropagation();
      this.panel?.classList.toggle('open');
    });
    document.addEventListener('click', (event) => {
      if (!this.panel?.classList.contains('open')) return;
      if (this.panel.contains(event.target)) return;
      this.panel.classList.remove('open');
    });
    this.audio.addEventListener('loadedmetadata', () => {
      this.duration.textContent = formatTime(this.audio.duration);
      this.updatePositionState();
    });
    this.audio.addEventListener('timeupdate', () => {
      if (this.mode === 'local' && !this.dragging) {
        const percent = (this.audio.currentTime / (this.audio.duration || 1)) * 1000;
        this.seek.value = String(Math.round(percent));
        this.setFill(this.seek, percent / 10);
      }
      if (this.mode === 'local') this.current.textContent = formatTime(this.audio.currentTime);
      this.syncVisualClock();
    });
    this.audio.addEventListener('play', () => {
      this.toggle.classList.add('is-playing');
      document.body.classList.add('music-playing');
      this.setPlaybackState(true);
      this.startVisuals();
    });
    this.audio.addEventListener('pause', () => {
      if (this.mode === 'yandex') return;
      this.toggle.classList.remove('is-playing');
      document.body.classList.remove('music-playing');
      this.setPlaybackState(false);
      this.stopVisuals();
    });
    this.audio.addEventListener('ended', () => this.step(1));
    this.audio.addEventListener('error', () => {
      if (this.tracks.length) this.notify('Не удалось воспроизвести трек', 'warn');
    });
    this.seek.addEventListener('pointerdown', () => { this.dragging = true; });
    this.seek.addEventListener('pointerup', () => { this.dragging = false; });
    this.seek.addEventListener('change', () => {
      if (this.mode === 'yandex') {
        const duration = Number(this.yandexInfo?.duration) || 0;
        const position = (Number(this.seek.value) / 1000) * duration;
        this.yandexAction('seek', position);
        this.dragging = false;
        return;
      }
      this.audio.currentTime = (Number(this.seek.value) / 1000) * (this.audio.duration || 0);
      this.setFill(this.seek, Number(this.seek.value) / 10);
      this.dragging = false;
    });
    this.volume.addEventListener('input', () => {
      const percent = Math.max(0, Math.min(100, Number(this.volume.value) || 0));
      this.audio.volume = percent / 100;
      writeStorage(STORAGE_VOLUME, percent);
      this.setFill(this.volume, percent);
    });
    this.setFill(this.volume, Number(this.volume.value));
    this.setFill(this.seek, 0);
    this.seek.addEventListener('input', () => this.setFill(this.seek, Number(this.seek.value) / 10));
    this.bindMediaSession();
  }

  bindMediaSession() {
    const session = navigator.mediaSession;
    if (!session) return;
    const handle = (action, handler) => {
      try { session.setActionHandler(action, handler); } catch {}
    };
    handle('play', () => {
      if (this.mode === 'yandex') this.yandexAction('play');
      else if (this.audio.paused) this.playPause();
    });
    handle('pause', () => {
      if (this.mode === 'yandex') this.yandexAction('pause');
      else this.audio.pause();
    });
    handle('playpause', () => {
      if (this.mode === 'yandex') this.toggleYandexAction();
      else this.playPause();
    });
    handle('nexttrack', () => {
      if (this.mode === 'yandex') this.yandexAction('next');
      else this.step(1);
    });
    handle('previoustrack', () => {
      if (this.mode === 'yandex') this.yandexAction('prev');
      else this.step(-1);
    });
    handle('seekto', (details) => {
      if (!details || !Number.isFinite(details.seekTime)) return;
      if (this.mode === 'yandex') this.yandexAction('seek', details.seekTime);
      else this.audio.currentTime = details.seekTime;
    });
    handle('seekbackward', (details) => {
      const delta = details?.seekOffset || 10;
      if (this.mode === 'yandex') this.yandexAction('seek', Math.max(0, (this.yandexInfo?.position || 0) - delta));
      else this.audio.currentTime = Math.max(0, this.audio.currentTime - delta);
    });
    handle('seekforward', (details) => {
      const delta = details?.seekOffset || 10;
      if (this.mode === 'yandex') this.yandexAction('seek', (this.yandexInfo?.position || 0) + delta);
      else this.audio.currentTime = Math.min(this.audio.duration || this.audio.currentTime + delta, this.audio.currentTime + delta);
    });
  }

  updateMediaMetadata(title, artist, artworkUrl) {
    this.panelTitle.textContent = title || 'VibeLauncher Radio';
    this.panelArtist.textContent = artist || '';
    this.updatePositionState();
    const session = navigator.mediaSession;
    if (!session || typeof window.MediaMetadata !== 'function') return;
    try {
      const artwork = artworkUrl ? [{ src: artworkUrl, sizes: '512x512', type: artworkUrl.startsWith('data:image/svg') ? 'image/svg+xml' : 'image/png' }] : [];
      session.metadata = new window.MediaMetadata({ title: title || 'VibeLauncher Radio', artist: artist || 'VibeLauncher', album: 'VibeLauncher', artwork });
    } catch {}
  }

  setPlaybackState(playing) {
    const session = navigator.mediaSession;
    if (!session) return;
    try { session.playbackState = playing ? 'playing' : 'paused'; } catch {}
  }

  updatePositionState() {
    const session = navigator.mediaSession;
    if (!session || typeof session.setPositionState !== 'function') return;
    const duration = this.mode === 'yandex' ? Number(this.yandexInfo?.duration) : this.audio.duration;
    const position = this.mode === 'yandex' ? Number(this.yandexInfo?.position) : this.audio.currentTime;
    const rate = this.mode === 'yandex' && String(this.yandexInfo?.status).toLowerCase() !== 'playing' ? 0 : 1;
    if (!Number.isFinite(duration) || duration <= 0) return;
    try {
      session.setPositionState({
        duration,
        playbackRate: rate || 1,
        position: Math.max(0, Math.min(duration, Number.isFinite(position) ? position : 0)),
      });
    } catch {}
  }

  setCover(source, fallbackGlyph = '♪') {
    if (!this.cover) return;
    this.cover.replaceChildren();
    if (source) {
      const image = document.createElement('img');
      image.src = source;
      image.alt = '';
      image.decoding = 'async';
      this.cover.append(image);
      this.cover.classList.add('has-cover');
    } else {
      this.cover.textContent = fallbackGlyph;
      this.cover.classList.remove('has-cover');
    }
    if (this.bigCover) {
      if (source) {
        this.bigCover.src = source;
        this.bigCover.hidden = false;
      } else {
        this.bigCover.removeAttribute('src');
        this.bigCover.hidden = true;
      }
    }
  }

  setSourceBadge(mode, label = '') {
    if (this.sourceBadge) this.sourceBadge.textContent = label || SOURCE_LABELS[this.sourceChoice] || 'LOCAL';
    if (this.sourceSelect) this.sourceSelect.value = this.sourceChoice || (mode === 'local' ? 'local' : 'yandex');
    if (this.sessionSelect) this.sessionSelect.hidden = mode !== 'yandex';
    if (this.playlist) this.playlist.classList.toggle('is-yandex', mode === 'yandex');
  }

  badgeForSmtc(info) {
    if (info?.group === 'spotify' || info?.sourceKind === 'spotify-desktop') return 'SPOTIFY';
    if (info?.group === 'yandex' || (info?.sourceKind === 'browser' && info?.browserYandexHint)) return info.sourceKind === 'browser' ? 'YANDEX BROWSER' : 'YANDEX MUSIC';
    if (info?.appLabel) return String(info.appLabel).toUpperCase();
    if (info?.sourceKind === 'browser') return 'BROWSER';
    return 'MEDIA';
  }

  externalTitle(group = this.yandexGroup) {
    return SERVICE_TITLES[group] || SERVICE_TITLES[''];
  }

  renderPlaylist() {
    if (!this.playlist) return;
    this.playlist.replaceChildren();
    if (this.mode === 'yandex') {
      const sessions = this.yandexInfo?.sessions || [];
      if (!this.yandexInfo?.active) {
        this.playlist.append(makeElement('div', 'player-playlist-empty', 'Нет активной медиа-сессии. Запустите трек в Spotify, Яндекс Музыке, браузере или другом плеере.'));
        return;
      }
      const activeSource = this.yandexSource || this.yandexInfo.source;
      for (const item of sessions) {
        const row = makeElement('button', 'player-playlist-row');
        row.type = 'button';
        row.dataset.playerSession = item.source;
        if (item.source === activeSource) row.classList.add('active');
        const copy = makeElement('span', 'player-playlist-copy');
        copy.append(
          makeElement('strong', '', item.title || item.appLabel || item.source),
          makeElement('small', '', `${item.appLabel || 'Источник'}${item.artist ? ` · ${item.artist}` : ''} · ${item.status || ''}`),
        );
        row.append(makeElement('span', 'player-playlist-dot'), copy);
        this.playlist.append(row);
      }
      return;
    }
    for (const track of this.tracks) {
      const row = makeElement('button', 'player-playlist-row');
      row.type = 'button';
      row.dataset.playerTrack = track.id;
      if (track === this.tracks[this.index]) row.classList.add('active');
      const copy = makeElement('span', 'player-playlist-copy');
      copy.append(makeElement('strong', '', track.title), makeElement('small', '', track.artist || 'Локальная музыка'));
      row.append(makeElement('span', 'player-playlist-dot'), copy);
      this.playlist.append(row);
    }
    if (!this.tracks.length) {
      this.playlist.append(makeElement('div', 'player-playlist-empty', 'Добавьте MP3/OGG/WAV/FLAC — обложки появятся автоматически.'));
    }
  }

  setFill(input, percent) {
    if (!input) return;
    const value = Math.max(0, Math.min(100, Number(percent) || 0));
    input.style.setProperty('--fill', value.toFixed(2));
    if (input === this.seek) this.panel?.style.setProperty('--fill', value.toFixed(2));
  }

  async load() {
    try {
      const result = await call(vibe.music.list());
      this.setTracks(result.tracks || []);
    } catch (error) {
      this.notify(error.message, 'error');
    }
  }

  setTracks(tracks) {
    this.tracks = tracks;
    if (!tracks.length) {
      this.title.textContent = 'VibeLauncher Radio';
      this.artist.textContent = 'Добавьте свою музыку';
      this.setCover(coverForTrack({ id: 'vibelauncher-radio', title: 'VibeLauncher Radio', artist: '' }).dataUrl);
      this.updateMediaMetadata('VibeLauncher Radio', 'VibeLauncher', this.cover?.querySelector('img')?.src);
      this.renderPlaylist();
      return;
    }
    const savedTrack = readStorage(STORAGE_TRACK, '');
    const savedIndex = savedTrack ? tracks.findIndex((track) => track.id === savedTrack) : -1;
    if (this.index >= tracks.length) this.index = 0;
    if (savedIndex >= 0 && !this.audio.currentSrc) this.index = savedIndex;
    this.applyMeta();
    if (!this.audio.src && tracks[this.index]) this.audio.src = tracks[this.index].url;
  }

  applyMeta() {
    const track = this.tracks[this.index];
    if (!track) return;
    this.title.textContent = track.title;
    this.artist.textContent = track.artist;
    const art = coverForTrack(track);
    this.setCover(art.dataUrl);
    this.sourceChoice = 'local';
    this.setSourceBadge('local', 'LOCAL');
    this.duration.textContent = '0:00';
    this.current.textContent = '0:00';
    this.seek.value = '0';
    this.setFill(this.seek, 0);
    this.updateMediaMetadata(track.title, track.artist, art.dataUrl);
    this.setPlaybackState(!this.audio.paused);
    this.renderPlaylist();
  }

  select(index, autoplay = false) {
    if (!this.tracks.length) return;
    this.index = (index + this.tracks.length) % this.tracks.length;
    const track = this.tracks[this.index];
    this.audio.src = track.url;
    writeStorage(STORAGE_TRACK, track.id);
    this.applyMeta();
    this.syncVisualSource();
    if (autoplay) this.playPause();
  }

  // A second, silent audio element feeds the analyser. The audible element is
  // never routed through Web Audio, so a CORS/taint failure can't mute music.
  ensureVisualSource() {
    if (this.visualSource) return this.visualAnalyser;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return null;
      const context = new Ctx();
      const clone = new Audio();
      clone.preload = 'auto';
      clone.src = this.audio.currentSrc || this.audio.src;
      clone.currentTime = this.audio.currentTime || 0;
      const source = context.createMediaElementSource(clone);
      const analyser = context.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.72;
      source.connect(analyser);
      this.visualAudio = clone;
      this.visualContext = context;
      this.visualSource = source;
      this.visualAnalyser = analyser;
      this.frequency = new Uint8Array(analyser.frequencyBinCount);
      context.resume?.().catch(() => {});
      if (!this.audio.paused) clone.play().catch(() => {});
      return analyser;
    } catch {
      this.teardownVisualSource();
      return null;
    }
  }

  teardownVisualSource() {
    try { this.visualSource?.disconnect(); } catch {}
    try { this.visualAnalyser?.disconnect(); } catch {}
    try { this.visualAudio?.pause(); } catch {}
    try { this.visualContext?.close(); } catch {}
    this.visualSource = null;
    this.visualAnalyser = null;
    this.visualAudio = null;
    this.visualContext = null;
    this.frequency = null;
  }

  syncVisualSource() {
    const clone = this.visualAudio;
    if (!clone) return;
    const url = this.audio.currentSrc || this.audio.src;
    if (url && clone.src !== url) {
      clone.src = url;
      clone.currentTime = this.audio.currentTime || 0;
      if (!this.audio.paused) clone.play().catch(() => {});
    }
  }

  syncVisualClock() {
    const clone = this.visualAudio;
    if (!clone || this.visualSynthetic) return;
    if (this.audio.paused) {
      if (!clone.paused) clone.pause();
      return;
    }
    if (Math.abs((clone.currentTime || 0) - (this.audio.currentTime || 0)) > 0.35) {
      clone.currentTime = this.audio.currentTime || 0;
    }
    if (clone.paused) clone.play().catch(() => {});
  }

  setVisualBars(levels) {
    for (let i = 0; i < this.bars.length; i++) {
      const value = levels[i] ?? 0.16;
      this.bars[i].style.setProperty('--eq', Math.max(0.12, Math.min(1, value)).toFixed(2));
    }
  }

  startVisuals() {
    if (this.visualFrame) return;
    if (document.body.classList.contains('reduce-motion')) return;
    if (this.mode === 'yandex') this.visualSynthetic = true;
    else if (!this.visualSynthetic) this.ensureVisualSource();
    const levels = { bass: 0, mid: 0, high: 0 };
    const root = document.documentElement.style;
    const tick = (time) => {
      this.visualFrame = requestAnimationFrame(tick);
      if (time - this.visualLast < 33) return;
      this.visualLast = time;
      const inYandex = this.mode === 'yandex';
      const playing = inYandex
        ? String(this.yandexInfo?.status || '').toLowerCase() === 'playing'
        : !this.audio.paused;
      if (!playing) return;
      let bass = 0.16;
      let mid = 0.12;
      let high = 0.08;
      const data = this.frequency;
      const live = Boolean(this.visualAnalyser && data && !this.visualSynthetic);
      if (live) {
        this.visualAnalyser.getByteFrequencyData(data);
        const average = (from, to) => {
          let sum = 0;
          for (let i = from; i < to && i < data.length; i++) sum += data[i];
          return sum / ((to - from) * 255);
        };
        bass = average(1, 7);
        mid = average(7, 30);
        high = average(30, 72);
        if (bass + mid + high < 0.015) {
          this.visualSilent += 1;
          // Local files taint the media element on some Windows builds; the
          // analyser then stays at zero forever. Fall back to a timed pulse.
          if (this.visualSilent > 45) {
            this.visualSynthetic = true;
            try { this.visualAudio?.pause(); } catch {}
          }
        } else {
          this.visualSilent = 0;
        }
      }
      const syntheticTime = inYandex || !this.audio.currentTime ? performance.now() / 1000 : (this.audio.currentTime || performance.now() / 1000);
      const beat = syntheticTime * (118 / 60) * Math.PI * 2;
      if (!live || this.visualSynthetic) {
        bass = 0.34 + 0.42 * Math.pow(0.5 + 0.5 * Math.sin(beat), 3);
        mid = 0.28 + 0.34 * Math.abs(Math.sin(beat * 0.5 + 1.1));
        high = 0.2 + 0.3 * Math.abs(Math.sin(beat * 1.8 + 0.4));
      }
      levels.bass += (bass - levels.bass) * 0.42;
      levels.mid += (mid - levels.mid) * 0.36;
      levels.high += (high - levels.high) * 0.32;
      root.setProperty('--bass', levels.bass.toFixed(3));
      root.setProperty('--mid', levels.mid.toFixed(3));
      root.setProperty('--high', levels.high.toFixed(3));

      const barLevels = this.bars.map((_, index) => {
        if (live && !this.visualSynthetic) {
          const from = 1 + index * 3;
          const to = Math.min(data.length, from + 4);
          let sum = 0;
          for (let i = from; i < to; i++) sum += data[i];
          const energy = sum / Math.max(1, (to - from) * 255);
          return 0.16 + Math.min(1, energy * 1.35) * 0.84;
        }
        const wave = Math.pow(0.5 + 0.5 * Math.sin(beat + index * 0.72), 2);
        const counter = 0.6 + 0.4 * Math.abs(Math.sin(beat * 0.53 + index * 1.37));
        return 0.18 + (0.34 + 0.5 * wave) * counter * (0.7 + levels.bass * 0.4);
      });
      this.setVisualBars(barLevels);
    };
    this.visualFrame = requestAnimationFrame(tick);
  }

  stopVisuals() {
    if (this.visualFrame) cancelAnimationFrame(this.visualFrame);
    this.visualFrame = 0;
    this.visualSilent = 0;
    try { this.visualAudio?.pause(); } catch {}
    const root = document.documentElement.style;
    root.setProperty('--bass', '0');
    root.setProperty('--mid', '0');
    root.setProperty('--high', '0');
    this.setVisualBars([]);
  }

  step(delta) {
    this.select(this.index + delta, !this.audio.paused);
  }

  async playPause() {
    if (!this.tracks.length) {
      await this.load();
      if (!this.tracks.length) return;
      this.select(0, false);
    }
    if (!this.audio.src) this.audio.src = this.tracks[this.index].url;
    if (this.audio.paused) {
      try { await this.audio.play(); } catch (error) { this.notify('Не удалось запустить трек', 'error'); }
    } else {
      this.audio.pause();
    }
  }

  toggleYandexAction() {
    if (!this.yandexInfo?.active) {
      this.yandexAction('playpause');
      return;
    }
    const playing = String(this.yandexInfo.status).toLowerCase() === 'playing';
    const optimistic = {
      ...this.yandexInfo,
      status: playing ? 'Paused' : 'Playing',
    };
    this.yandexInfo = optimistic;
    this.renderYandex(optimistic);
    this.yandexAction('playpause');
  }

  async toggleYandex() {
    await this.toggleService('yandex');
  }

  async toggleService(service) {
    const group = service === 'spotify' ? 'spotify' : 'yandex';
    if (this.mode === 'yandex' && this.yandexGroup === group && !this.yandexSource) {
      this.stopYandex();
      return;
    }
    await this.startYandex('', group);
  }

  async startYandex(source = '', group = undefined) {
    if (this.mode === 'yandex' && source) {
      this.yandexSource = source;
      this.yandexThumb = '';
      await this.yandexTick();
      return;
    }
    this.audio.pause();
    this.mode = 'yandex';
    if (group !== undefined) this.yandexGroup = group || '';
    this.yandexSource = source || '';
    this.yandexThumb = '';
    this.sourceChoice = this.yandexGroup === 'yandex' ? 'yandex' : (this.yandexGroup === 'spotify' ? 'spotify' : 'system');
    for (const id of ['playerYandex', 'playerSpotify']) {
      document.getElementById(id)?.classList.toggle('active', id === `player${this.yandexGroup === 'spotify' ? 'Spotify' : 'Yandex'}`);
    }
    this.volume.disabled = true;
    this.setSourceBadge('yandex', SOURCE_LABELS[this.sourceChoice]);
    this.toggle.classList.remove('is-playing');
    this.title.textContent = this.externalTitle();
    this.artist.textContent = 'Ищем активную медиа-сессию…';
    this.setCover(coverForSmtc({}).dataUrl);
    this.renderPlaylist();
    const info = await this.yandexTick();
    if (!info?.active) {
      const service = this.yandexGroup;
      const message = service === 'spotify'
        ? 'Spotify не найден — откройте приложение или веб-плеер Spotify'
        : service === 'yandex'
          ? 'Яндекс Музыка не найдена — откройте приложение или вкладку с музыкой'
          : 'Активная медиа-сессия не найдена — включите музыку в браузере или плеере';
      this.notify(message, 'warn');
      if (service) await call(vibe.music.openSource(service)).catch(() => {});
    }
    this.scheduleYandex();
  }

  scheduleYandex() {
    if (this.yandexTimer) clearTimeout(this.yandexTimer);
    if (this.mode !== 'yandex') return;
    const delay = document.hidden ? 15000 : 6000;
    this.yandexTimer = setTimeout(async () => {
      this.yandexTimer = null;
      if (this.mode !== 'yandex') return;
      if (document.hidden) { this.scheduleYandex(); return; }
      const info = await this.yandexTick();
      if (info === null) this.yandexFailures = (this.yandexFailures || 0) + 1;
      else this.yandexFailures = 0;
      if (this.yandexFailures >= 4) {
        this.notify('Системная медиа-сессия недоступна — плеер остановлен', 'warn');
        this.stopYandex();
        return;
      }
      this.scheduleYandex();
    }, delay);
  }

  stopYandex() {
    if (this.yandexTimer) clearTimeout(this.yandexTimer);
    this.yandexTimer = null;
    this.yandexFailures = 0;
    this.mode = 'local';
    this.yandexInfo = null;
    this.yandexSource = '';
    this.yandexGroup = '';
    this.yandexThumb = '';
    this.sourceChoice = 'local';
    this.visualSynthetic = false;
    document.getElementById('playerYandex')?.classList.remove('active');
    document.getElementById('playerSpotify')?.classList.remove('active');
    this.volume.disabled = false;
    document.body.classList.remove('music-playing');
    this.stopVisuals();
    this.setSourceBadge('local', 'LOCAL');
    this.applyMeta();
    this.setPlaybackState(!this.audio.paused);
    this.renderPlaylist();
  }

  async yandexTick() {
    try {
      const info = await call(vibe.music.smtc({ action: 'status', source: this.yandexSource, group: this.yandexSource ? '' : this.yandexGroup }));
      this.yandexInfo = info;
      this.renderYandex(info);
      return info;
    } catch (error) {
      this.renderYandex({ active: false });
      return null;
    }
  }

  populateSessions(info) {
    if (!this.sourceSelect) return;
    const sessions = Array.isArray(info?.sessions) ? info.sessions : [];
    if (!sessions.length) {
      this.sessionSelect.hidden = true;
      this.sessionSelect.replaceChildren();
      return;
    }
    const current = this.yandexSource || info.source || sessions[0].source;
    this.sessionSelect.replaceChildren();
    for (const item of sessions) {
      const option = document.createElement('option');
      option.value = item.source;
      option.textContent = `${item.appLabel || 'Источник'}: ${item.title || item.artist || item.source}`;
      this.sessionSelect.append(option);
    }
    if (sessions.some((item) => item.source === current)) this.sessionSelect.value = current;
    this.sessionSelect.hidden = false;
  }

  renderYandex(info) {
    if (!info?.active) {
      this.title.textContent = this.externalTitle();
      this.artist.textContent = 'Нет активной медиа-сессии';
      this.setCover(coverForSmtc({}).dataUrl);
      this.toggle.classList.remove('is-playing');
      this.current.textContent = '0:00';
      this.duration.textContent = '0:00';
      this.seek.value = '0';
      this.setFill(this.seek, 0);
      this.setSourceBadge('yandex', SOURCE_LABELS[this.sourceChoice] || 'MEDIA');
      this.populateSessions(info);
      this.renderPlaylist();
      document.body.classList.remove('music-playing');
      this.stopVisuals();
      this.setPlaybackState(false);
      return;
    }
    this.title.textContent = info.title || this.externalTitle();
    this.artist.textContent = info.artist || (info.appLabel ? `${info.appLabel} · системная сессия` : 'Системная сессия');
    const thumbKey = `${info.source || ''}|${info.title || ''}|${info.artist || ''}|${info.album || ''}`;
    if (thumbKey !== this.yandexThumbKey) {
      this.yandexThumbKey = thumbKey;
      this.yandexThumb = '';
    }
    if (info.thumbnail && info.thumbnail.startsWith('data:image/')) this.yandexThumb = info.thumbnail;
    const art = this.yandexThumb
      ? { dataUrl: this.yandexThumb, kind: 'artwork' }
      : coverForSmtc(info);
    this.setCover(art.dataUrl);
    const badge = this.badgeForSmtc(info);
    this.setSourceBadge('yandex', badge);
    const playing = String(info.status).toLowerCase() === 'playing';
    this.toggle.classList.toggle('is-playing', playing);
    this.current.textContent = formatTime(info.position);
    this.duration.textContent = formatTime(info.duration);
    this.seek.value = info.duration > 0 ? String(Math.min(1000, Math.round((info.position / info.duration) * 1000))) : '0';
    this.setFill(this.seek, info.duration > 0 ? Math.min(100, (info.position / info.duration) * 100) : 0);
    this.updateMediaMetadata(info.title || this.externalTitle(), info.artist || info.appLabel || 'System media', art.dataUrl);
    this.populateSessions(info);
    this.renderPlaylist();
    if (playing && this.mode === 'yandex') {
      document.body.classList.add('music-playing');
      this.setPlaybackState(true);
      this.startVisuals();
    } else {
      document.body.classList.remove('music-playing');
      this.setPlaybackState(false);
      this.stopVisuals();
    }
  }

  async yandexAction(action, position = -1) {
    try {
      const info = await call(vibe.music.smtc({ action, position, source: this.yandexSource, group: this.yandexSource ? '' : this.yandexGroup }));
      this.yandexInfo = info;
      this.renderYandex(info);
      if (this.mode === 'yandex') this.scheduleYandex();
    } catch (error) {
      this.notify(error.message, 'error');
    }
  }

  async importMusic() {
    try {
      const result = await call(vibe.music.import());
      if (result.cancelled) return;
      this.setTracks(result.tracks || []);
      const count = result.added?.length || 0;
      if (count) this.notify(`Добавлено треков: ${count}`, 'info');
    } catch (error) {
      this.notify(error.message, 'error');
    }
  }
}

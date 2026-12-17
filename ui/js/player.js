import { call, vibe } from './api.js';

function formatTime(value) {
  if (!Number.isFinite(value) || value < 0) return '0:00';
  const total = Math.floor(value);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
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
    this.audio = new Audio();
    this.audio.preload = 'metadata';
    this.audio.volume = 0.7;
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
    this.bind();
    this.load();
  }

  bind() {
    this.toggle.addEventListener('click', () => this.mode === 'yandex' ? this.yandexAction('playpause') : this.playPause());
    document.getElementById('playerPrev').addEventListener('click', () => this.mode === 'yandex' ? this.yandexAction('prev') : this.step(-1));
    document.getElementById('playerNext').addEventListener('click', () => this.mode === 'yandex' ? this.yandexAction('next') : this.step(1));
    document.getElementById('playerImport').addEventListener('click', () => this.importMusic());
    document.getElementById('playerFolder').addEventListener('click', () => call(vibe.music.openFolder()).catch((error) => this.notify(error.message, 'error')));
    document.getElementById('playerYandex').addEventListener('click', () => this.toggleYandex());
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
    });
    this.audio.addEventListener('timeupdate', () => {
      if (!this.dragging) {
        const percent = (this.audio.currentTime / (this.audio.duration || 1)) * 1000;
        this.seek.value = String(Math.round(percent));
        this.setFill(this.seek, percent / 10);
      }
      this.current.textContent = formatTime(this.audio.currentTime);
      this.syncVisualClock();
    });
    this.audio.addEventListener('play', () => {
      this.toggle.classList.add('is-playing');
      document.body.classList.add('music-playing');
      this.startVisuals();
    });
    this.audio.addEventListener('pause', () => {
      this.toggle.classList.remove('is-playing');
      // Switching to Yandex pauses the local element; the light show must keep
      // running for the system track in that case.
      if (this.mode === 'yandex') return;
      document.body.classList.remove('music-playing');
      this.stopVisuals();
    });
    this.audio.addEventListener('ended', () => this.step(1));
    this.audio.addEventListener('error', () => {
      if (this.tracks.length) this.notify('Не удалось прочитать аудиофайл', 'warn');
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
      this.audio.volume = Number(this.volume.value) / 100;
      this.setFill(this.volume, Number(this.volume.value));
    });
    this.setFill(this.volume, Number(this.volume.value));
    this.setFill(this.seek, 0);
    this.seek.addEventListener('input', () => this.setFill(this.seek, Number(this.seek.value) / 10));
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
      this.artist.textContent = 'Добавьте музыку кнопкой +';
      this.cover.textContent = '♪';
      return;
    }
    if (this.index >= tracks.length) this.index = 0;
    this.applyMeta();
    if (!this.audio.src && tracks[this.index]) this.audio.src = tracks[this.index].url;
  }

  applyMeta() {
    const track = this.tracks[this.index];
    if (!track) return;
    this.title.textContent = track.title;
    this.artist.textContent = track.artist;
    this.cover.textContent = (track.title || '♪').slice(0, 1).toUpperCase();
    this.duration.textContent = '0:00';
    this.current.textContent = '0:00';
    this.seek.value = '0';
    this.setFill(this.seek, 0);
  }

  select(index, autoplay = false) {
    if (!this.tracks.length) return;
    this.index = (index + this.tracks.length) % this.tracks.length;
    this.audio.src = this.tracks[this.index].url;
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
      if (this.visualAnalyser && !this.visualSynthetic) {
        const data = this.frequency;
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
      if (this.visualSynthetic || !this.visualAnalyser) {
        const time2 = this.mode === 'yandex' || !this.audio.currentTime ? performance.now() / 1000 : this.audio.currentTime;
        const beat = time2 * (118 / 60) * Math.PI * 2;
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
      try { await this.audio.play(); } catch (error) { this.notify('Не удалось включить трек', 'error'); }
    } else {
      this.audio.pause();
    }
  }

  async toggleYandex() {
    if (this.mode === 'yandex') {
      this.stopYandex();
      return;
    }
    this.audio.pause();
    this.mode = 'yandex';
    document.getElementById('playerYandex').classList.add('active');
    this.volume.disabled = true;
    const info = await this.yandexTick();
    if (!info?.active) {
      this.notify('Запусти Яндекс Музыку — плеер подхватит системную медиасессию', 'warn');
      await call(vibe.music.openYandex()).catch(() => {});
    }
    this.scheduleYandex();
  }

  scheduleYandex() {
    if (this.yandexTimer) clearTimeout(this.yandexTimer);
    if (this.mode !== 'yandex') return;
    const delay = document.hidden ? 12000 : 3000;
    this.yandexTimer = setTimeout(async () => {
      this.yandexTimer = null;
      if (this.mode !== 'yandex') return;
      if (document.hidden) { this.scheduleYandex(); return; }
      const info = await this.yandexTick();
      if (info === null) this.yandexFailures = (this.yandexFailures || 0) + 1;
      else this.yandexFailures = 0;
      if (this.yandexFailures >= 4) {
        this.notify('Системная медиасессия недоступна — опрос остановлен', 'warn');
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
    this.visualSynthetic = false;
    document.getElementById('playerYandex').classList.remove('active');
    this.volume.disabled = false;
    document.body.classList.remove('music-playing');
    this.stopVisuals();
    this.applyMeta();
  }

  async yandexTick() {
    try {
      const info = await call(vibe.music.smtc({ action: 'status' }));
      this.yandexInfo = info;
      this.renderYandex(info);
      return info;
    } catch (error) {
      this.renderYandex({ active: false });
      return null;
    }
  }

  renderYandex(info) {
    if (!info?.active) {
      this.title.textContent = 'Яндекс Музыка';
      this.artist.textContent = 'Нет активного трека';
      this.cover.textContent = 'Я';
      this.toggle.classList.remove('is-playing');
      this.current.textContent = '0:00';
      this.duration.textContent = '0:00';
      this.seek.value = '0';
      this.setFill(this.seek, 0);
      document.body.classList.remove('music-playing');
      this.stopVisuals();
      return;
    }
    this.title.textContent = info.title || 'Яндекс Музыка';
    this.artist.textContent = info.artist || (info.source ? 'Системная медиасессия' : 'Яндекс Музыка');
    this.cover.textContent = 'Я';
    const playing = String(info.status).toLowerCase() === 'playing';
    this.toggle.classList.toggle('is-playing', playing);
    this.current.textContent = formatTime(info.position);
    this.duration.textContent = formatTime(info.duration);
    this.seek.value = info.duration > 0 ? String(Math.min(1000, Math.round((info.position / info.duration) * 1000))) : '0';
    this.setFill(this.seek, info.duration > 0 ? Math.min(100, (info.position / info.duration) * 100) : 0);
    // The system media session can't be analysed, so the ambient light show
    // runs on a synthetic beat while Yandex Music is playing.
    if (playing && this.mode === 'yandex') {
      document.body.classList.add('music-playing');
      this.startVisuals();
    } else {
      document.body.classList.remove('music-playing');
      this.stopVisuals();
    }
  }

  async yandexAction(action, position = -1) {
    try {
      const info = await call(vibe.music.smtc({ action, position }));
      this.yandexInfo = info;
      this.renderYandex(info);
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

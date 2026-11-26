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
    this.toggle = document.getElementById('playerToggle');
    this.title = document.getElementById('playerTitle');
    this.artist = document.getElementById('playerArtist');
    this.cover = document.getElementById('playerCover');
    this.seek = document.getElementById('playerSeek');
    this.volume = document.getElementById('playerVolume');
    this.current = document.getElementById('playerCurrent');
    this.duration = document.getElementById('playerDuration');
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
    this.audio.addEventListener('loadedmetadata', () => {
      this.duration.textContent = formatTime(this.audio.duration);
    });
    this.audio.addEventListener('timeupdate', () => {
      if (!this.dragging) this.seek.value = String(Math.round((this.audio.currentTime / (this.audio.duration || 1)) * 1000));
      this.current.textContent = formatTime(this.audio.currentTime);
    });
    this.audio.addEventListener('play', () => { this.toggle.textContent = '❚❚'; });
    this.audio.addEventListener('pause', () => { this.toggle.textContent = '▶'; });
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
      this.dragging = false;
    });
    this.volume.addEventListener('input', () => { this.audio.volume = Number(this.volume.value) / 100; });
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
  }

  select(index, autoplay = false) {
    if (!this.tracks.length) return;
    this.index = (index + this.tracks.length) % this.tracks.length;
    this.audio.src = this.tracks[this.index].url;
    this.applyMeta();
    if (autoplay) this.playPause();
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
    this.yandexTimer = setInterval(() => this.yandexTick(), 2000);
  }

  stopYandex() {
    if (this.yandexTimer) clearInterval(this.yandexTimer);
    this.yandexTimer = null;
    this.mode = 'local';
    this.yandexInfo = null;
    document.getElementById('playerYandex').classList.remove('active');
    this.volume.disabled = false;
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
      this.toggle.textContent = '▶';
      this.current.textContent = '0:00';
      this.duration.textContent = '0:00';
      this.seek.value = '0';
      return;
    }
    this.title.textContent = info.title || 'Яндекс Музыка';
    this.artist.textContent = info.artist || (info.source ? 'Системная медиасессия' : 'Яндекс Музыка');
    this.cover.textContent = 'Я';
    this.toggle.textContent = String(info.status).toLowerCase() === 'playing' ? '❚❚' : '▶';
    this.current.textContent = formatTime(info.position);
    this.duration.textContent = formatTime(info.duration);
    this.seek.value = info.duration > 0 ? String(Math.min(1000, Math.round((info.position / info.duration) * 1000))) : '0';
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

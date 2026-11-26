import { THEMES, applyTheme } from './theme.js';

const SLIDES = [
  {
    title: 'Твой мир. Совсем рядом.',
    text: 'VibeLauncher собирает версии, миры и любимые сборки в одном месте. Больше не нужно искать папки и вспоминать, где что лежит.',
  },
  {
    title: 'Скины, которые видно в игре',
    text: 'Загружай PNG, выбирай модель и применяй скин. Для поддерживаемых версий лаунчер сам подготовит Fabric или Forge.',
  },
  {
    title: 'Моды и сборки — в один клик',
    text: 'Modrinth, импорт .mrpack и .mcpack, проверка зависимостей и переключение Fabric ⇄ Forge с предупреждением о несовместимых модах.',
  },
  {
    title: 'Сделай лаунчер своим',
    text: 'Выбери тему и акцент. Включи жидкое стекло или поставь панораму из своего последнего мира — всё в разделе «Персонализация».',
  },
];

export class Onboarding {
  constructor({ settings, onFinish }) {
    this.settings = settings || {};
    this.onFinish = onFinish;
    this.index = 0;
    this.timer = null;
    this.root = document.getElementById('onboarding');
    this.step = document.getElementById('onboardingStep');
    this.title = document.getElementById('onboardingTitle');
    this.text = document.getElementById('onboardingText');
    this.dots = document.getElementById('onboardingDots');
    this.next = document.getElementById('onboardingNext');
    this.skip = document.getElementById('onboardingSkip');
    if (this.next) this.next.addEventListener('click', () => this.advance());
    if (this.skip) this.skip.addEventListener('click', () => this.finish());
  }

  show() {
    if (!this.root) return;
    this.root.classList.remove('hidden');
    this.render();
    this.schedule();
  }

  schedule() {
    clearTimeout(this.timer);
    if (this.index < SLIDES.length - 1) this.timer = setTimeout(() => this.advance(), 6500);
  }

  render() {
    const slide = SLIDES[this.index];
    this.step.textContent = `${String(this.index + 1).padStart(2, '0')} / ${String(SLIDES.length).padStart(2, '0')}`;
    this.title.textContent = slide.title;
    this.text.textContent = slide.text;
    this.dots.replaceChildren();
    SLIDES.forEach((_, index) => {
      const dot = document.createElement('span');
      dot.className = `onboarding-dot${index === this.index ? ' active' : ''}`;
      this.dots.append(dot);
    });
    if (this.index === SLIDES.length - 1) {
      this.next.textContent = 'Настроить стиль';
      this.renderThemePicker();
    } else {
      this.next.textContent = 'Далее';
    }
  }

  renderThemePicker() {
    if (document.getElementById('onboardingThemes')) return;
    const grid = document.createElement('div');
    grid.id = 'onboardingThemes';
    grid.className = 'theme-grid';
    grid.style.marginTop = '14px';
    for (const [id, theme] of Object.entries(THEMES)) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `theme-card${(this.settings.theme || 'forest') === id ? ' active' : ''}`;
      const swatch = document.createElement('span');
      swatch.className = 'theme-swatch';
      swatch.style.setProperty('--swatch-a', theme.accent);
      swatch.style.setProperty('--swatch-b', theme.surface2);
      const name = document.createElement('strong');
      name.textContent = theme.name;
      const note = document.createElement('small');
      note.textContent = theme.note;
      button.append(swatch, name, note);
      button.addEventListener('click', () => {
        this.settings.theme = id;
        this.settings.accent = '';
        grid.querySelectorAll('.theme-card').forEach((card) => card.classList.toggle('active', card === button));
        applyTheme(this.settings);
      });
      grid.append(button);
    }
    this.text.after(grid);
  }

  advance() {
    if (this.index < SLIDES.length - 1) {
      this.index += 1;
      this.render();
      this.schedule();
    } else {
      this.finish();
    }
  }

  async finish() {
    clearTimeout(this.timer);
    const patch = { onboardingDone: true, theme: this.settings.theme || 'forest', accent: this.settings.accent || '' };
    try { await this.onFinish?.(patch); } catch {}
    this.root?.classList.add('hidden');
  }
}

const HEART_PATH = 'M12 21.2 3.4 12.4C3.4 7.4 6.3 4.6 9.2 4.6c1.4 0 2.3.8 2.8 2.4.5-1.6 1.4-2.4 2.8-2.4 2.9 0 5.8 2.8 5.8 7.8z';
const HEART_HI_PATH = 'M5.2 8.4c0-1.1.7-2 1.8-2.4-.4 1.1-.2 2 .6 2.8-.9.5-2 .3-2.4-.4Z';

export function createHearts(container, count = 10, { small = false } = {}) {
  container.replaceChildren();
  container.classList.toggle('hearts-sm', small);
  for (let index = 0; index < count; index++) {
    const heart = document.createElement('div');
    heart.className = 'heart';
    heart.style.setProperty('--i', String(index));
    heart.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">
      <path class="heart-track" d="${HEART_PATH}" transform="translate(0 1)"/>
      <path class="heart-base" d="${HEART_PATH}"/>
      <path class="heart-hi" d="${HEART_HI_PATH}"/>
      <path class="heart-fill" d="${HEART_PATH}"/>
      <path class="heart-fill-hi" d="${HEART_HI_PATH}"/>
    </svg>`;
    container.append(heart);
  }
  return container;
}

export function setHearts(container, percent = 0, { beating = false } = {}) {
  const hearts = [...container.children];
  if (hearts.length === 0) createHearts(container);
  const value = Math.max(0, Math.min(100, Number(percent) || 0));
  const key = `${value.toFixed(1)}:${Boolean(beating)}:${container.children.length}`;
  if (container.dataset.heartKey === key) return;
  container.dataset.heartKey = key;
  [...container.children].forEach((heart, index) => {
    const fill = Math.max(0, Math.min(1, value / 10 - index));
    heart.style.setProperty('--p', fill.toFixed(3));
    heart.classList.toggle('beat', Boolean(beating) && fill > 0);
    heart.classList.toggle('filled', fill > 0);
  });
}

export function animateHearts(container, from, to, ms = 600) {
  const start = performance.now();
  const initial = Number(from) || 0;
  const target = Number(to) || 0;
  function frame(now) {
    const t = Math.min(1, (now - start) / ms);
    const eased = 1 - (1 - t) ** 3;
    setHearts(container, initial + (target - initial) * eased);
    if (t < 1) requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
